import asyncio
import io
import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from main import app  # noqa: E402
from core.auth_utils import create_access_token  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services.medical_records import extraction, processing, text_extraction  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402
from services.medical_records.extraction import (  # noqa: E402
    build_lab_rows,
    detect_report_date,
    parse_lab_lines,
)
from services.medical_records.text_extraction import ExtractionError, PageText  # noqa: E402

# Document routes need a signed-in person: the shared service key alone is refused (see test_medical_access.py).
AUTH = {
    "X-MedAssist-Key": "dev_local_gateway_key_secret_123",
    "Authorization": "Bearer " + create_access_token({"sub": "doc_003", "role": "doctor", "doctor_id": "doc_003"}),
}
client = TestClient(app)

HEADER = "Synthetic patient record | Patient DEMO-001 | 2026-11-06"
LAB_LINES = [
    "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
    "White blood cells 7.4 10^9/L; reference 4.0 - 11.0",
    "TSH 2.1 mIU/L; reference <4.2",
    "Urine nitrite Negative",
]
FOOTER = "Synthetic training fixture - page 1"


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR", raising=False)


def make_pdf(pages):
    """Build a tiny text PDF (Helvetica) without extra dependencies."""
    objects = []
    kids = " ".join(f"{4 + 2 * i} 0 R" for i in range(len(pages)))
    objects.append(b"<< /Type /Catalog /Pages 2 0 R >>")
    objects.append(f"<< /Type /Pages /Kids [{kids}] /Count {len(pages)} >>".encode())
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>")
    for i, lines in enumerate(pages):
        parts = ["BT", "/F1 12 Tf", "16 TL", "50 780 Td"]
        for line in lines:
            escaped = line.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")
            parts.append(f"({escaped}) Tj T*")
        parts.append("ET")
        stream = "\n".join(parts).encode("latin-1")
        objects.append(
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents {5 + 2 * i} 0 R "
            f"/Resources << /Font << /F1 3 0 R >> >> >>".encode()
        )
        objects.append(b"<< /Length %d >>\nstream\n" % len(stream) + stream + b"\nendstream")
    out = bytearray(b"%PDF-1.4\n")
    offsets = []
    for index, body in enumerate(objects, start=1):
        offsets.append(len(out))
        out += f"{index} 0 obj\n".encode() + body + b"\nendobj\n"
    xref = len(out)
    out += f"xref\n0 {len(objects) + 1}\n".encode() + b"0000000000 65535 f \n"
    for offset in offsets:
        out += f"{offset:010d} 00000 n \n".encode()
    out += f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\nstartxref\n{xref}\n%%EOF\n".encode()
    return bytes(out)


def lab_pdf():
    return make_pdf([[HEADER, *LAB_LINES, FOOTER]])


def upload(content=None, name="report.pdf", mime="application/pdf", category="laboratory", patient="pat_001"):
    return client.post(
        "/api/documents/upload",
        headers=AUTH,
        files={"file": (name, content if content is not None else lab_pdf(), mime)},
        data={"patient_id": patient, "category": category},
    )


def get_doc(document_id):
    res = client.get(f"/api/documents/{document_id}", headers=AUTH)
    assert res.status_code == 200
    return res.json()


def get_extractions(document_id):
    res = client.get(f"/api/documents/{document_id}/extractions", headers=AUTH)
    assert res.status_code == 200
    return res.json()


# ------------------------------------------------------------ F1 upload validation

def test_upload_rejects_renamed_or_unsupported_files():
    assert upload(b"MZ\x90\x00 definitely not a pdf").status_code == 400
    bad_type = upload(lab_pdf(), name="report.docx", mime="application/pdf")
    assert bad_type.status_code == 400 and bad_type.json()["code"] == "UNSUPPORTED_FILE_TYPE"
    wrong_mime = upload(lab_pdf(), name="report.pdf", mime="text/plain")
    assert wrong_mime.status_code == 400 and wrong_mime.json()["code"] == "UNSUPPORTED_FILE_TYPE"
    assert upload(b"", name="empty.pdf").status_code == 400


def test_upload_accepts_both_category_spellings_and_stores_the_gateway_one():
    res = upload(category="clinical_history")
    assert res.status_code == 201
    assert res.json()["category"] == "clinical-history"
    assert upload(category="radiology").status_code == 400


def test_upload_response_has_the_new_progress_fields():
    body = upload().json()
    for key in ("page_count", "error_message", "processing_step", "report_date"):
        assert key in body
    assert body["status"] == "uploaded"


# ------------------------------------------------------------ pipeline

def test_lab_pdf_is_processed_into_unreviewed_extractions():
    document_id = upload().json()["document_id"]
    doc = get_doc(document_id)
    assert doc["status"] == "needs-review"
    assert doc["page_count"] == 1
    assert doc["error_message"] is None
    assert doc["report_date"] == "2026-11-06"

    body = get_extractions(document_id)
    assert body["total"] == 4
    by_name = {item["test_name"]: item for item in body["items"]}
    assert set(by_name) == {"Hemoglobin", "White blood cells", "TSH", "Urine nitrite"}

    hemoglobin = by_name["Hemoglobin"]
    assert hemoglobin["extracted"] == {"value_text": "13.8", "value_number": 13.8, "unit": "g/dL"}
    assert hemoglobin["reference_range"]["low"] == 12 and hemoglobin["reference_range"]["high"] == 16
    assert hemoglobin["canonical_test_key"] == "hemoglobin"
    assert hemoglobin["report_date"] == "2026-11-06"
    assert hemoglobin["source_page"] == 1
    assert hemoglobin["source_excerpt"] == LAB_LINES[0]
    assert hemoglobin["confidence"] == 0.9 and hemoglobin["is_uncertain"] is False

    tsh = by_name["TSH"]
    assert tsh["reference_range"]["low"] is None and tsh["reference_range"]["high"] == 4.2

    nitrite = by_name["Urine nitrite"]
    assert nitrite["extracted"]["value_text"] == "Negative"
    assert nitrite["extracted"]["value_number"] is None
    assert nitrite["is_uncertain"] is True  # qualitative: a doctor must look at it


def test_every_extraction_starts_unreviewed_and_nothing_is_verified():
    document_id = upload().json()["document_id"]
    for item in get_extractions(document_id)["items"]:
        assert item["review"] == {
            "status": "pending", "verified": None, "flag_reason": None,
            "acknowledged_uncertain": False, "reviewed_by": None, "reviewed_at": None,
        }
        assert item["version"] == 1


def test_non_lab_document_stores_text_and_has_no_extractions():
    document_id = upload(make_pdf([["Chest X-ray report, no lab values on this page."]]), category="imaging").json()["document_id"]
    doc = get_doc(document_id)
    assert doc["status"] == "needs-review"
    assert get_extractions(document_id)["total"] == 0
    assert lab_repo.get_pages(document_id)[0]["source"] == "pdf_text"


def test_page_text_is_stored_with_its_source():
    document_id = upload().json()["document_id"]
    pages = lab_repo.get_pages(document_id)
    assert len(pages) == 1 and "Hemoglobin" in pages[0]["text"]


def test_extractions_for_unknown_document_is_404():
    res = client.get("/api/documents/docm_missing/extractions", headers=AUTH)
    assert res.status_code == 404 and res.json()["code"] == "DOCUMENT_NOT_FOUND"


# ------------------------------------------------------------ failures and retry

def test_document_without_results_fails_with_a_safe_message():
    doc_pdf = make_pdf([["This page has plenty of readable words but no laboratory values at all."]])
    document_id = upload(doc_pdf).json()["document_id"]
    doc = get_doc(document_id)
    assert doc["status"] == "failed"
    assert doc["error_message"] == "No lab values could be read from this document."


def test_failure_message_never_contains_report_content_or_file_name(monkeypatch):
    def boom(data, content_type):
        raise RuntimeError("Hemoglobin 13.8 g/dL secret-report.pdf")

    monkeypatch.setattr(processing, "extract_pages", boom)
    document_id = upload(name="secret-report.pdf").json()["document_id"]
    doc = get_doc(document_id)
    assert doc["status"] == "failed"
    assert doc["error_message"] == "Processing failed. Try again later."
    assert "Hemoglobin" not in doc["error_message"] and "secret" not in doc["error_message"]


def test_failed_document_can_be_retried_and_then_succeeds(monkeypatch):
    real = processing.extract_pages
    calls = {"n": 0}

    def flaky(data, content_type):
        calls["n"] += 1
        if calls["n"] == 1:
            raise ExtractionError("OCR_UNAVAILABLE")
        return real(data, content_type)

    monkeypatch.setattr(processing, "extract_pages", flaky)
    document_id = upload().json()["document_id"]
    assert get_doc(document_id)["status"] == "failed"
    assert get_doc(document_id)["error_message"] == "Text recognition is not available for this file."

    retry = client.post(f"/api/documents/{document_id}/analyze", headers=AUTH)
    assert retry.status_code == 200
    assert retry.json()["status"] == "processing"

    doc = get_doc(document_id)
    assert doc["status"] == "needs-review" and doc["error_message"] is None
    assert get_extractions(document_id)["total"] == 4


def test_retry_is_refused_for_analyzed_or_unknown_documents():
    document_id = upload().json()["document_id"]
    assert get_doc(document_id)["status"] == "needs-review"
    again = client.post(f"/api/documents/{document_id}/analyze", headers=AUTH)
    assert again.status_code == 409 and again.json()["code"] == "ALREADY_ANALYZED"
    missing = client.post("/api/documents/docm_missing/analyze", headers=AUTH)
    assert missing.status_code == 404 and missing.json()["code"] == "DOCUMENT_NOT_FOUND"


def test_a_document_that_is_already_processing_cannot_be_started_twice():
    document_id = upload().json()["document_id"]
    lab_repo.DOC_MEM_STORE[document_id]["status"] = "processing"
    res = client.post(f"/api/documents/{document_id}/analyze", headers=AUTH)
    assert res.status_code == 409 and res.json()["code"] == "PROCESSING_IN_PROGRESS"
    assert lab_repo.claim_document(document_id, ("uploaded", "failed")) is None


def test_scanned_file_without_ocr_fails_cleanly(monkeypatch):
    pil = pytest.importorskip("PIL.Image")
    monkeypatch.setattr(text_extraction, "ocr_available", lambda: False)
    buffer = io.BytesIO()
    pil.new("RGB", (20, 20), "white").save(buffer, "PNG")
    document_id = upload(buffer.getvalue(), name="scan.png", mime="image/png").json()["document_id"]
    doc = get_doc(document_id)
    assert doc["status"] == "failed"
    assert doc["error_message"] == "Text recognition is not available for this file."


def test_ai_unavailable_is_reported_when_rules_find_nothing(monkeypatch):
    monkeypatch.setenv("MEDASSIST_AI_FORCE_ERROR", "503")
    doc_pdf = make_pdf([["This page has plenty of readable words but no laboratory values at all."]])
    document_id = upload(doc_pdf).json()["document_id"]
    assert get_doc(document_id)["error_message"] == "The AI service is unavailable. Try again later."


# ------------------------------------------------------------ parser and safety rules

def test_parser_reads_result_lines_and_ignores_headers_dates_and_page_labels():
    page = PageText(1, "\n".join([HEADER, "Complete Blood Count", *LAB_LINES, FOOTER]), "pdf_text")
    names = [c["test_name"] for c in parse_lab_lines(page)]
    assert names == ["Hemoglobin", "White blood cells", "TSH", "Urine nitrite"]


def test_parser_accepts_colon_and_parenthesised_range():
    page = PageText(1, "Glucose: 95 mg/dL (70-99)", "pdf_text")
    (candidate,) = parse_lab_lines(page)
    assert candidate["value_text"] == "95" and candidate["unit"] == "mg/dL"
    assert candidate["reference_range_text"] == "70-99"


def test_parser_reads_a_range_printed_after_the_unit_without_a_separator():
    line = "Sodium 140 mmol/L 135 - 145"
    (candidate,) = parse_lab_lines(PageText(1, line, "pdf_text"))
    assert candidate["test_name"] == "Sodium" and candidate["value_text"] == "140"
    assert candidate["unit"] == "mmol/L" and candidate["reference_range_text"] == "135 - 145"
    assert candidate["source_excerpt"] == line


def test_parser_skips_an_abnormal_marker_between_value_and_unit_without_using_it():
    line = "TSH 6.2 H mIU/L; reference 0.4 - 4.0"
    (candidate,) = parse_lab_lines(PageText(1, line, "pdf_text"))
    assert candidate["test_name"] == "TSH" and candidate["value_text"] == "6.2"
    assert candidate["unit"] == "mIU/L"  # the marker is not mistaken for the unit
    assert candidate["reference_range_text"] == "0.4 - 4.0"
    assert candidate["source_excerpt"] == line  # the original line is kept exactly


def test_the_missed_rows_become_reviewable_rows_with_numbers_from_the_text_only():
    pages = [PageText(1, "Sodium 140 mmol/L 135 - 145\nTSH 6.2 H mIU/L; reference 0.4 - 4.0", "pdf_text")]
    rows, *_ = asyncio.run(build_lab_rows(pages, "2026-11-06"))
    by_name = {row["test_name"]: row for row in rows}
    assert set(by_name) == {"Sodium", "TSH"}
    assert by_name["Sodium"]["value_number"] == 140
    assert (by_name["Sodium"]["range_low"], by_name["Sodium"]["range_high"]) == (135, 145)
    assert by_name["TSH"]["value_number"] == 6.2
    assert (by_name["TSH"]["range_low"], by_name["TSH"]["range_high"]) == (0.4, 4.0)


def test_a_lone_L_stays_a_unit_and_a_trailing_H_is_left_as_it_was():
    (volume,) = parse_lab_lines(PageText(1, "Urine volume 2 L; reference 1 - 3", "pdf_text"))
    assert volume["unit"] == "L" and volume["reference_range_text"] == "1 - 3"
    (trailing,) = parse_lab_lines(PageText(1, "Hemoglobin 13.8 H", "pdf_text"))
    assert trailing["unit"] == "H"  # unchanged behaviour: nothing is guessed, the row stays visible


def test_page_labels_and_phone_like_lines_are_still_not_results():
    text = "\n".join(["Page 2 of 5", "Phone 555 - 1234", "Report date: 2026-11-06"])
    assert parse_lab_lines(PageText(1, text, "pdf_text")) == []


def test_ocr_text_always_needs_acknowledgement():
    pages = [PageText(1, "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0", "ocr")]
    rows, *_ = asyncio.run(build_lab_rows(pages, "2026-11-06"))
    assert rows[0]["confidence"] == 0.75 and rows[0]["is_uncertain"] is True
    assert rows[0]["value_number"] == 13.8  # parsed, but still flagged uncertain


def test_invented_llm_row_is_kept_as_uncertain_not_trusted(monkeypatch):
    async def fake_llm(pages):
        return (
            [{
                "test_name": "Hemoglobin", "value_text": "9.1", "unit": "g/dL",
                "reference_range_text": "12-16", "source_excerpt": "Hemoglobin 9.1 g/dL",
                "source_page": 1, "confidence": 0.99,
            }],
            "test-model", "lab_extract_v1",
        )

    monkeypatch.setattr(extraction, "_llm_candidates", fake_llm)
    pages = [PageText(1, "Some unrelated text with no result lines at all in it.", "pdf_text")]
    rows, model, _prompt, ai_error = asyncio.run(build_lab_rows(pages, None))
    assert ai_error is None and model == "test-model"
    assert rows[0]["is_uncertain"] is True and rows[0]["value_number"] is None
    assert rows[0]["value_text"] == "9.1"  # original kept for the reviewer


def test_report_date_detection_is_conservative():
    def pages(text):
        return [PageText(1, text, "pdf_text")]

    assert detect_report_date(pages("Report date: 2026-11-06\nHemoglobin 13.8 g/dL")) == "2026-11-06"
    assert detect_report_date(pages(HEADER)) == "2026-11-06"
    assert detect_report_date(pages("Collected 2026-11-01\nReported 2026-11-03")) is None  # two dates
    assert detect_report_date(pages("Report date: 2026-13-45")) is None  # not a real date
    assert detect_report_date(pages("No date anywhere on this page")) is None
    assert detect_report_date([]) is None


def test_text_extraction_rejects_unknown_types_and_garbage():
    with pytest.raises(ExtractionError) as unknown:
        text_extraction.extract_pages(b"abc", "text/plain")
    assert unknown.value.code == "UNSUPPORTED_FILE_TYPE"
    with pytest.raises(ExtractionError) as garbage:
        text_extraction.extract_pages(b"%PDF-1.4 not really a pdf", "application/pdf")
    assert garbage.value.code == "UNSUPPORTED_FILE_TYPE"
