"""HTTP-level tests for F5 (lab review) and F8 (extractions), memory mode, synthetic data only."""
import logging
import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from core.auth_utils import create_access_token  # noqa: E402
from main import app  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402

KEY = {"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}
client = TestClient(app)

DOC = "docm_review01"
PATIENT = "pat_001"


def bearer(role="doctor", sub="doc_003"):
    token = create_access_token({"sub": sub, "role": role, "doctor_id": sub if role == "doctor" else None})
    return {**KEY, "Authorization": f"Bearer {token}"}


DOCTOR = None  # built per test (fixture) so the token never expires mid-run


def _row(result_id, name, value_text, value_number, unit, confidence, uncertain, low=None, high=None):
    return {
        "result_id": result_id, "document_id": DOC, "patient_id": PATIENT, "test_name": name,
        "canonical_test_key": name.lower().replace(" ", "_"), "report_date": "2026-11-06",
        "value_text": value_text, "value_number": value_number, "unit": unit,
        "range_low": low, "range_high": high, "range_text": None,
        "source_page": 1, "source_excerpt": f"{name} {value_text}",
        "confidence": confidence, "is_uncertain": uncertain,
        "model": "rule-parser", "prompt_version": "lab_rules_v1",
    }


@pytest.fixture(autouse=True)
def seeded(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    lab_repo.DOC_MEM_STORE[DOC] = {
        "document_id": DOC, "patient_id": PATIENT, "file_name": "r.pdf", "category": "laboratory",
        "mime_type": "application/pdf", "file_size_bytes": 10, "object_path": "x", "storage_url": "x",
        "file_url": "x", "status": "needs-review", "uploaded_by": "doc_003",
        "uploaded_at": "2026-11-20T10:00:00+02:00", "page_count": 1, "error_message": None,
        "processing_step": "ready", "report_date": "2026-11-06",
    }
    lab_repo._RESULTS_MEM[DOC] = [
        _row("lab_clean", "Hemoglobin", "13.8", 13.8, "g/dL", 0.9, False, 12, 16),
        _row("lab_ocr", "Glucose", "95", 95.0, "mg/dL", 0.75, True, 70, 99),
        _row("lab_qual", "Urine nitrite", "Negative", None, None, 0.9, True),
    ]


def review(result_id, decision, version=1, headers=None, **extra):
    body = {"patient_id": PATIENT, "result_id": result_id, "expected_version": version,
            "decision": decision, **extra}
    return client.post(f"/api/labs/{DOC}/review", headers=headers or bearer(), json=body)


def extraction(result_id):
    items = client.get(f"/api/documents/{DOC}/extractions", headers=bearer()).json()["items"]
    return next(i for i in items if i["result_id"] == result_id)


def test_verify_clean_result_records_reviewer_and_bumps_version():
    res = review("lab_clean", "verify")
    assert res.status_code == 200
    body = res.json()
    assert body["review"]["status"] == "verified"
    assert body["review"]["reviewed_by"] == "doc_003"
    assert body["review"]["verified"]["value_number"] == 13.8
    assert body["version"] == 2
    assert body["extracted"]["value_text"] == "13.8"  # original untouched


def test_uncertain_result_needs_acknowledgement():
    refused = review("lab_ocr", "verify")
    assert refused.status_code == 400 and refused.json()["code"] == "INVALID_INPUT"
    assert extraction("lab_ocr")["review"]["status"] == "pending"
    ok = review("lab_ocr", "verify", acknowledge_uncertain=True)
    assert ok.status_code == 200 and ok.json()["review"]["acknowledged_uncertain"] is True


def test_stale_version_is_a_409_and_changes_nothing():
    assert review("lab_clean", "verify").status_code == 200
    stale = review("lab_clean", "flag", version=1, flag_reason="Looks wrong")
    assert stale.status_code == 409 and stale.json()["code"] == "VERSION_CONFLICT"
    assert extraction("lab_clean")["review"]["status"] == "verified"


def test_verifying_twice_is_refused():
    review("lab_clean", "verify")
    again = review("lab_clean", "verify", version=2)
    assert again.status_code == 409 and again.json()["code"] == "ALREADY_REVIEWED"


def test_correcting_after_verify_removes_verification_and_keeps_original():
    review("lab_clean", "verify")
    res = review("lab_clean", "correct", version=2,
                 edit={"value_number": 14.1, "unit": "g/dL", "low": 12, "high": 16})
    assert res.status_code == 200
    body = res.json()
    assert body["review"]["status"] == "corrected"
    assert body["review"]["reviewed_by"] is None and body["review"]["reviewed_at"] is None
    assert body["extracted"]["value_number"] == 13.8
    verified = review("lab_clean", "verify", version=3)
    assert verified.status_code == 200
    assert verified.json()["review"]["verified"]["value_number"] == 14.1


def test_implausible_or_incomplete_corrections_are_refused():
    negative = review("lab_clean", "correct", edit={"value_number": -5, "unit": "g/dL"})
    assert negative.status_code == 400
    no_unit = review("lab_clean", "correct", edit={"value_number": 14})
    assert no_unit.status_code == 400
    inverted = review("lab_clean", "correct", edit={"value_number": 14, "unit": "g/dL", "low": 16, "high": 12})
    assert inverted.status_code == 400
    assert extraction("lab_clean")["review"]["status"] == "pending"


def test_flag_requires_a_reason_and_clears_any_verified_value():
    assert review("lab_clean", "flag").status_code == 400
    review("lab_clean", "verify")
    flagged = review("lab_clean", "flag", version=2, flag_reason="Unit unreadable")
    assert flagged.status_code == 200
    assert flagged.json()["review"]["verified"] is None
    assert flagged.json()["review"]["flag_reason"] == "Unit unreadable"


def test_document_becomes_validated_only_when_every_result_is_verified_or_flagged():
    review("lab_clean", "verify")
    review("lab_ocr", "verify", acknowledge_uncertain=True)
    assert client.get(f"/api/documents/{DOC}", headers=bearer()).json()["status"] == "needs-review"
    review("lab_qual", "flag", flag_reason="Qualitative, review manually")
    assert client.get(f"/api/documents/{DOC}", headers=bearer()).json()["status"] == "validated"
    review("lab_clean", "correct", version=2, edit={"value_number": 14, "unit": "g/dL"})
    assert client.get(f"/api/documents/{DOC}", headers=bearer()).json()["status"] == "needs-review"


def test_qualitative_result_cannot_be_verified_without_a_value_and_unit():
    res = review("lab_qual", "verify", acknowledge_uncertain=True)
    assert res.status_code == 400


def test_service_key_alone_cannot_review():
    res = review("lab_clean", "verify", headers=KEY)
    assert res.status_code == 401


def test_patient_role_cannot_review():
    res = review("lab_clean", "verify", headers=bearer(role="patient", sub="pat_001"))
    assert res.status_code == 403


def test_result_must_belong_to_the_document_and_patient():
    wrong_patient = client.post(
        f"/api/labs/{DOC}/review", headers=bearer(),
        json={"patient_id": "pat_002", "result_id": "lab_clean", "expected_version": 1, "decision": "verify"},
    )
    assert wrong_patient.status_code == 404 and wrong_patient.json()["code"] == "RESULT_NOT_FOUND"
    missing = review("lab_nope", "verify")
    assert missing.status_code == 404


def test_unknown_fields_and_the_removed_batch_shape_are_rejected():
    extra = review("lab_clean", "verify", surprise=True)
    assert extra.status_code == 400
    batch = client.post(
        f"/api/labs/{DOC}/review", headers=bearer(),
        json={"patient_id": PATIENT, "decisions": [{"result_id": "lab_clean", "decision": "validate"}],
              "reviewer_id": "anyone"},
    )
    assert batch.status_code == 400 and batch.json()["code"] == "INVALID_INPUT"
    assert extraction("lab_clean")["review"]["status"] == "pending"


def test_error_responses_never_contain_lab_values():
    res = review("lab_clean", "verify", version=9)
    assert "13.8" not in res.text and "Hemoglobin" not in res.text


def test_a_failed_observation_mirror_is_logged_without_lab_data_and_the_review_still_succeeds(monkeypatch, caplog):
    def broken_mirror(_extraction):
        raise RuntimeError("Hemoglobin 13.8 could not be written")

    monkeypatch.setattr(lab_repo, "sync_observation", broken_mirror)
    with caplog.at_level(logging.WARNING):
        res = review("lab_clean", "verify")
    assert res.status_code == 200 and res.json()["review"]["status"] == "verified"
    assert "observation sync failed" in caplog.text
    assert "lab_clean" in caplog.text and "RuntimeError" in caplog.text
    assert "13.8" not in caplog.text and "Hemoglobin" not in caplog.text
