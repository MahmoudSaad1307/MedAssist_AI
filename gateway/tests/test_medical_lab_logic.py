import copy
import os
import sys

import pytest

# Ensure the gateway package root is importable (same convention as test_gateway_contract.py)
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from services.medical_records.lab_logic import (  # noqa: E402
    allowed_file,
    apply_review,
    build_knowledge_query,
    build_trend_text_alternative,
    can_chart_as_one_series,
    canonical_test_key,
    error_response,
    is_eligible,
    is_patient_visible,
    normalize_category,
    normalize_unit,
    parse_reference_range,
    select_validated_observations,
    validate_document_input,
    validate_extraction_candidate,
    validate_sources,
    validate_upload,
)

BASE = {
    "result_id": "r1", "patient_id": "p1", "document_id": "d1", "test_name": "Hemoglobin",
    "canonical_test_key": "hemoglobin", "report_date": "2026-11-06",
    "extracted": {"value_text": "13.8", "value_number": 13.8, "unit": "g/dL"},
    "reference_range": {"low": 12, "high": 16, "text": "12-16"},
    "confidence": .95, "is_uncertain": False, "version": 1,
    "review": {"status": "pending", "verified": None, "flag_reason": None, "acknowledged_uncertain": False, "reviewed_by": None, "reviewed_at": None},
}

NOW = "2026-11-21T12:00:00+02:00"


def req(decision="verify", **kwargs):
    return {"expected_version": 1, "decision": decision, "acknowledge_uncertain": False, **kwargs}


# ---- ported from n8n/tests/test_lab_logic.py ----

def test_document_input_and_allowlist():
    assert validate_document_input({"file_url": "u"}) == ["original_filename", "patient_id", "uploaded_by"]
    assert allowed_file("report.PDF") and allowed_file("scan.jpeg")
    assert not allowed_file("report.docx")


def test_one_sided_and_missing_range_are_not_guessed():
    assert parse_reference_range("<200")["high"] == 200
    assert parse_reference_range(">=4")["low"] == 4
    assert parse_reference_range("qualitative")["low"] is None
    assert normalize_unit("mg / dl") == "mg/dL"
    assert normalize_unit("mmol/l") == "mmol/L"


def test_uncertain_verify_requires_acknowledgement():
    item = copy.deepcopy(BASE)
    item["is_uncertain"] = True
    with pytest.raises(ValueError, match="INVALID_INPUT"):
        apply_review(item, req(), "doctor_demo", NOW)
    updated = apply_review(item, req(acknowledge_uncertain=True), "doctor_demo", NOW)
    assert updated["review"]["acknowledged_uncertain"] is True


def test_verify_and_correction_after_verify_resets_review_and_preserves_ocr():
    verified = apply_review(copy.deepcopy(BASE), req(), "doctor_demo", NOW)
    original_text = verified["extracted"]["value_text"]
    corrected = apply_review(
        verified,
        {"expected_version": 2, "decision": "correct", "edit": {"value_number": 14, "unit": "g/dL", "low": 12, "high": 16}},
        "doctor_demo",
        "2026-11-21T12:01:00+02:00",
    )
    assert corrected["review"]["status"] == "corrected"
    assert corrected["review"]["reviewed_by"] is None
    assert corrected["extracted"]["value_text"] == original_text
    assert not is_eligible(corrected)


def test_corrected_value_requires_and_supports_a_later_explicit_verify():
    corrected = apply_review(
        copy.deepcopy(BASE),
        {"expected_version": 1, "decision": "correct", "edit": {"value_number": 14.2, "unit": "g/dL", "low": 12, "high": 16}},
        "doctor_demo",
        NOW,
    )
    verified = apply_review(
        corrected,
        {"expected_version": 2, "decision": "verify", "acknowledge_uncertain": False},
        "doctor_demo",
        "2026-11-21T12:01:00+02:00",
    )
    assert verified["review"]["status"] == "verified"
    assert verified["review"]["verified"]["value_number"] == 14.2
    assert verified["extracted"]["value_number"] == 13.8


def test_stale_version_conflicts():
    with pytest.raises(ValueError, match="VERSION_CONFLICT"):
        apply_review(copy.deepcopy(BASE), {**req(), "expected_version": 9}, "doctor_demo", NOW)


def test_flagged_result_has_no_verified_value_and_is_excluded():
    flagged = apply_review(copy.deepcopy(BASE), req("flag", flag_reason="Unreadable source"), "doctor_demo", NOW)
    assert flagged["review"]["verified"] is None
    assert select_validated_observations([flagged]) == []


def test_only_reviewed_verified_records_with_report_date_are_selected():
    verified = apply_review(copy.deepcopy(BASE), req(), "doctor_demo", NOW)
    assert len(select_validated_observations([verified])) == 1
    no_date = copy.deepcopy(verified)
    no_date["report_date"] = None
    assert select_validated_observations([no_date]) == []


def test_mixed_units_are_refused():
    rows = [
        {"patient_id": "p", "canonical_test_key": "glucose", "unit": "mg/dL"},
        {"patient_id": "p", "canonical_test_key": "glucose", "unit": "mmol/L"},
    ]
    assert not can_chart_as_one_series(rows)


def test_untrusted_excerpt_or_mismatched_value_is_uncertain_not_dropped():
    candidate = {
        "test_name": "Hemoglobin", "value_text": "12", "value_number": 13, "unit": "g/dL",
        "source_excerpt": "not in report", "source_page": 1, "confidence": .99,
    }
    result = validate_extraction_candidate(candidate, "report text")
    assert result["is_uncertain"] and result["value_number"] is None


def test_no_sources_means_no_generation_eligibility():
    assert not validate_sources(False, [])
    assert not validate_sources(True, [])
    assert validate_sources(True, [{"text": "grounded"}])


def test_retrieval_query_is_test_name_only_and_patient_visibility_requires_approval():
    assert build_knowledge_query("Hemoglobin") == "Hemoglobin"
    assert not is_patient_visible({"review_status": "pending"})
    assert is_patient_visible({"review_status": "approved"})


def test_trend_text_alternative_names_values_dates_and_range_labels():
    observations = [{
        "patient_id": "p1", "canonical_test_key": "hgb", "test_name": "Hemoglobin", "unit": "g/dL",
        "observed_on": "2026-11-06", "value_number": 13.8, "range_status": "within_range",
    }]
    text = build_trend_text_alternative(observations)
    assert "2026-11-06" in text and "13.8 g/dL" in text and "within_range" in text


def test_error_builder_does_not_accept_health_payload_fields():
    assert error_response("INVALID_INPUT", "Invalid request", ["patient_id"]) == {
        "error": "Invalid request", "code": "INVALID_INPUT", "details": ["patient_id"],
    }


def test_tsh_alias_uses_canonical_key():
    assert canonical_test_key("Thyroid stimulating hormone") == "tsh"


# ---- new: category spelling shared by the gateway (hyphen) and the UI (underscore) ----

def test_category_accepts_gateway_and_ui_spelling():
    assert normalize_category("clinical-history") == "clinical_history"
    assert normalize_category("clinical_history") == "clinical_history"
    assert normalize_category("Laboratory") == "laboratory"
    assert normalize_category("radiology") is None
    assert normalize_category(None) is None


def test_document_input_accepts_hyphenated_category_and_rejects_unknown():
    base = {"file_url": "u", "original_filename": "a.pdf", "patient_id": "p", "uploaded_by": "x"}
    assert validate_document_input({**base, "category": "clinical-history"}) == []
    assert validate_document_input({**base, "category": "radiology"}) == ["category"]


# ---- new: server-side upload validation ----

PDF = b"%PDF-1.7\n%synthetic"
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00" * 8
JPG = b"\xff\xd8\xff\xe0" + b"\x00" * 8


def test_valid_uploads_are_accepted():
    assert validate_upload("report.pdf", "application/pdf", PDF) is None
    assert validate_upload("scan.PNG", "image/png", PNG) is None
    assert validate_upload("photo.jpg", "image/jpeg", JPG) is None
    assert validate_upload("photo.jpeg", "image/jpeg; charset=binary", JPG) is None


def test_wrong_extension_or_mime_is_rejected():
    assert validate_upload("report.docx", "application/pdf", PDF) == "UNSUPPORTED_FILE_TYPE"
    assert validate_upload("report.pdf", "image/png", PDF) == "UNSUPPORTED_FILE_TYPE"
    assert validate_upload("report.pdf", None, PDF) == "UNSUPPORTED_FILE_TYPE"
    assert validate_upload(None, "application/pdf", PDF) == "UNSUPPORTED_FILE_TYPE"


def test_renamed_file_with_wrong_magic_bytes_is_rejected():
    assert validate_upload("report.pdf", "application/pdf", b"MZ\x90\x00 not a pdf") == "UNSUPPORTED_FILE_TYPE"
    assert validate_upload("scan.png", "image/png", JPG) == "UNSUPPORTED_FILE_TYPE"


def test_empty_upload_is_rejected():
    assert validate_upload("report.pdf", "application/pdf", b"") == "EMPTY_FILE"
