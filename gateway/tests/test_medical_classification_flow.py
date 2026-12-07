"""Stage B2: the classifier decides whether lab values are looked for. The user's chosen category is never changed."""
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
from services.medical_records import classification, extraction, processing  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402
from services.medical_records.text_extraction import PageText  # noqa: E402

AUTH = {
    "X-MedAssist-Key": "dev_local_gateway_key_secret_123",
    "Authorization": "Bearer " + create_access_token({"sub": "doc_003", "role": "doctor", "doctor_id": "doc_003"}),
}
client = TestClient(app)

LAB_LINES = [
    "Complete Blood Count",
    "Synthetic patient record | Patient DEMO-001 | 2026-11-06",
    "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
    "White blood cells 7.4 10^9/L; reference 4.0 - 11.0",
    "TSH 2.1 mIU/L; reference <4.2",
    "Urine nitrite Negative",
]
IMAGING_LINES = [
    "Chest X-ray report",
    "Findings: no acute cardiopulmonary abnormality.",
    "Impression: normal study.",
]
MEDICATION_LINES = [
    "Prescription",
    "Metformin 500 mg tablet, take 1 tablet twice daily",
    "Atorvastatin 20 mg once daily",
]
MIXED_LINES = [
    "Chief complaint: fatigue.",
    "Past medical history: none.",
    "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
    "Glucose 95 mg/dL; reference 70 - 99",
]
VAGUE_TEXT = "Scan of the chest taken yesterday, see attached."
UNCLEAR_LINES = ["This page has plenty of readable words but no laboratory values at all."]


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR", raising=False)


@pytest.fixture
def audits(monkeypatch):
    captured = []

    def capture(**kwargs):
        captured.append(kwargs)
        return "aud_test"

    monkeypatch.setattr(processing.StoreRepository, "write_audit", staticmethod(capture))
    return captured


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


def upload(lines, category):
    res = client.post(
        "/api/documents/upload",
        headers=AUTH,
        files={"file": ("report.pdf", make_pdf([lines]), "application/pdf")},
        data={"patient_id": "pat_001", "category": category},
    )
    assert res.status_code == 201
    return res.json()["document_id"]


def get_doc(document_id):
    res = client.get(f"/api/documents/{document_id}", headers=AUTH)
    assert res.status_code == 200
    return res.json()


def extraction_total(document_id):
    res = client.get(f"/api/documents/{document_id}/extractions", headers=AUTH)
    assert res.status_code == 200
    return res.json()["total"]


# ------------------------------------------------------------ routing by the suggestion

def test_an_imaging_report_left_on_the_laboratory_default_no_longer_fails():
    document_id = upload(IMAGING_LINES, "laboratory")
    doc = get_doc(document_id)
    assert doc["status"] == "needs-review" and doc["error_message"] is None
    assert doc["category"] == "laboratory"  # the user's choice is kept, never overwritten
    assert extraction_total(document_id) == 0


def test_a_medication_list_left_on_the_laboratory_default_no_longer_fails():
    document_id = upload(MEDICATION_LINES, "laboratory")
    assert get_doc(document_id)["status"] == "needs-review"
    assert extraction_total(document_id) == 0


def test_a_lab_report_filed_under_another_category_is_still_read():
    document_id = upload(LAB_LINES, "imaging")
    doc = get_doc(document_id)
    assert doc["status"] == "needs-review" and doc["category"] == "imaging"
    assert extraction_total(document_id) == 4


def test_a_mixed_document_filed_as_laboratory_still_extracts_its_rows():
    document_id = upload(MIXED_LINES, "laboratory")  # the classifier cannot decide: the user's choice stands
    assert get_doc(document_id)["status"] == "needs-review"
    assert extraction_total(document_id) == 2


def test_an_unclear_document_filed_as_laboratory_still_fails_with_the_safe_message():
    document_id = upload(UNCLEAR_LINES, "laboratory")
    doc = get_doc(document_id)
    assert doc["status"] == "failed"
    assert doc["error_message"] == "No lab values could be read from this document."


def test_a_non_laboratory_document_with_a_non_laboratory_category_is_not_extracted():
    document_id = upload(MEDICATION_LINES, "medication")
    assert get_doc(document_id)["status"] == "needs-review"
    assert extraction_total(document_id) == 0


def test_a_confident_non_lab_document_is_not_sent_to_the_ai_for_extraction(monkeypatch):
    async def must_not_be_called(pages):
        raise AssertionError("the extraction AI must not run for a document that is clearly not a lab report")

    monkeypatch.setattr(extraction, "_llm_candidates", must_not_be_called)
    document_id = upload(IMAGING_LINES, "laboratory")
    assert get_doc(document_id)["status"] == "needs-review"


# ------------------------------------------------------------ audit of AI actions

def test_an_ai_classification_is_audited_without_report_text(monkeypatch, audits):
    monkeypatch.setattr(
        processing, "extract_pages", lambda data, content_type: [PageText(1, VAGUE_TEXT, "pdf_text")]
    )

    async def fake_ai(**kwargs):
        return {
            "output": {"category": "imaging", "confidence": 0.6},
            "model": "test-model",
            "prompt_version": "doc_classify_v1",
            "latency_ms": 1,
        }

    monkeypatch.setattr(classification, "generate_llm_completion", fake_ai)
    document_id = upload(["placeholder"], "imaging")

    entries = [entry for entry in audits if entry.get("action") == "medical_document_classified_by_ai"]
    assert len(entries) == 1
    entry = entries[0]
    assert entry["workflow_id"] == "document-classification"
    assert entry["model"] == "test-model" and entry["prompt_version"] == "doc_classify_v1"
    assert entry["entity_type"] == "medical_document" and entry["entity_id"] == document_id
    assert entry["actor"]
    assert "Scan of the chest" not in " ".join(str(value) for value in entry.values())


def test_no_ai_audit_when_the_rules_decide_or_the_ai_is_unavailable(audits):
    upload(IMAGING_LINES, "imaging")  # the rules decide: no AI call
    upload(UNCLEAR_LINES, "medication")  # the (test-mode) AI answers with nothing usable
    assert [entry for entry in audits if entry.get("action") == "medical_document_classified_by_ai"] == []


def test_an_ai_extraction_is_audited(monkeypatch, audits):
    text = "Hemoglobin level was 9.1 g/dL today in the sample"
    monkeypatch.setattr(processing, "extract_pages", lambda data, content_type: [PageText(1, text, "pdf_text")])

    async def fake_llm(pages):
        candidate = {
            "test_name": "Hemoglobin", "value_text": "9.1", "unit": "g/dL", "reference_range_text": None,
            "source_excerpt": text, "source_page": 1, "confidence": 0.7,
        }
        return [candidate], "test-model", "lab_extract_v1"

    monkeypatch.setattr(extraction, "_llm_candidates", fake_llm)
    document_id = upload(["placeholder"], "laboratory")

    assert extraction_total(document_id) == 1
    entries = [entry for entry in audits if entry.get("action") == "medical_document_ai_extraction"]
    assert len(entries) == 1
    assert entries[0]["workflow_id"] == "lab-report-analyzer"
    assert entries[0]["model"] == "test-model" and entries[0]["prompt_version"] == "lab_extract_v1"
    assert text not in " ".join(str(value) for value in entries[0].values())


def test_rule_based_extraction_writes_no_ai_audit(audits):
    upload(LAB_LINES, "laboratory")
    assert [entry for entry in audits if entry.get("action") == "medical_document_ai_extraction"] == []


# ------------------------------------------------------------ the suggestion is stored beside the category

SUGGESTION_FIELDS = ("suggested_category", "suggestion_source", "suggestion_confidence")


def test_the_upload_response_carries_empty_suggestion_fields():
    res = client.post(
        "/api/documents/upload",
        headers=AUTH,
        files={"file": ("report.pdf", make_pdf([LAB_LINES]), "application/pdf")},
        data={"patient_id": "pat_001", "category": "laboratory"},
    )
    assert res.status_code == 201
    body = res.json()
    for key in SUGGESTION_FIELDS:
        assert key in body and body[key] is None


def test_the_suggestion_is_stored_beside_the_users_category():
    doc = get_doc(upload(IMAGING_LINES, "laboratory"))
    assert doc["category"] == "laboratory"  # the user's choice is untouched
    assert doc["suggested_category"] == "imaging"
    assert doc["suggestion_source"] == "rule"
    assert 0.7 <= doc["suggestion_confidence"] <= 0.95


def test_a_lab_report_filed_elsewhere_is_suggested_as_laboratory():
    doc = get_doc(upload(LAB_LINES, "imaging"))
    assert doc["category"] == "imaging" and doc["suggested_category"] == "laboratory"


def test_an_undecided_document_has_no_suggestion():
    doc = get_doc(upload(UNCLEAR_LINES, "laboratory"))
    assert doc["status"] == "failed"
    assert all(doc[key] is None for key in SUGGESTION_FIELDS)


def test_an_ai_suggestion_is_stored_as_ai(monkeypatch):
    monkeypatch.setattr(
        processing, "extract_pages", lambda data, content_type: [PageText(1, VAGUE_TEXT, "pdf_text")]
    )

    async def fake_ai(**kwargs):
        return {
            "output": {"category": "imaging", "confidence": 0.6},
            "model": "test-model",
            "prompt_version": "doc_classify_v1",
            "latency_ms": 1,
        }

    monkeypatch.setattr(classification, "generate_llm_completion", fake_ai)
    doc = get_doc(upload(["placeholder"], "imaging"))
    assert doc["suggested_category"] == "imaging"
    assert doc["suggestion_source"] == "ai"
    assert doc["suggestion_confidence"] == 0.6


def test_a_retry_replaces_the_old_suggestion(monkeypatch):
    document_id = upload(IMAGING_LINES, "medication")
    assert get_doc(document_id)["suggested_category"] == "imaging"

    lab_repo.update_document(document_id, status="failed")
    monkeypatch.setattr(
        processing,
        "extract_pages",
        lambda data, content_type: [PageText(1, "\n".join(LAB_LINES), "pdf_text")],
    )
    retry = client.post(f"/api/documents/{document_id}/analyze", headers=AUTH)
    assert retry.status_code == 200

    doc = get_doc(document_id)
    assert doc["suggested_category"] == "laboratory" and doc["suggestion_source"] == "rule"
    assert doc["category"] == "medication"
    assert extraction_total(document_id) == 4
