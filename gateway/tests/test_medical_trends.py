"""F7 (trends) and F9 (validated observations): only doctor-verified values are ever charted."""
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


def headers(role="doctor", sub="doc_003", patient_id=None):
    claims = {"sub": sub, "role": role}
    if role == "doctor":
        claims["doctor_id"] = sub
    if patient_id:
        claims["patient_id"] = patient_id
    return {**KEY, "Authorization": f"Bearer {create_access_token(claims)}"}


def _row(result_id, document_id, patient_id, name, value, unit, report_date, low=12, high=16, confidence=0.9):
    return {
        "result_id": result_id, "document_id": document_id, "patient_id": patient_id, "test_name": name,
        "canonical_test_key": name.lower().replace(" ", "_"), "report_date": report_date,
        "value_text": str(value), "value_number": float(value), "unit": unit,
        "range_low": low, "range_high": high, "range_text": None, "source_page": 1,
        "source_excerpt": f"{name} {value}", "confidence": confidence, "is_uncertain": False,
    }


@pytest.fixture(autouse=True)
def seeded(monkeypatch):
    reset_memory_store()
    lab_repo.reset_lab_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    lab_repo._RESULTS_MEM["docm_a"] = [
        _row("lab_h1", "docm_a", "pat_001", "Hemoglobin", 11.2, "g/dL", "2026-09-01"),
        _row("lab_g1", "docm_a", "pat_001", "Glucose", 95, "mg/dL", "2026-09-01", 70, 99),
    ]
    lab_repo._RESULTS_MEM["docm_b"] = [
        _row("lab_h2", "docm_b", "pat_001", "Hemoglobin", 13.8, "g/dL", "2026-11-01"),
        _row("lab_h3", "docm_b", "pat_001", "Hemoglobin", 14.0, "g/dL", "2026-12-01"),
        _row("lab_other", "docm_b", "pat_002", "Hemoglobin", 9.0, "g/dL", "2026-11-01"),
    ]


def review(document_id, result_id, decision, patient_id="pat_001", version=1, **extra):
    body = {"patient_id": patient_id, "result_id": result_id, "expected_version": version,
            "decision": decision, **extra}
    res = client.post(f"/api/labs/{document_id}/review", headers=headers(), json=body)
    assert res.status_code == 200, res.text
    return res.json()


def trend(test="hemoglobin", patient="pat_001", hdrs=None):
    return client.get(f"/api/patients/{patient}/lab-trends", params={"test": test}, headers=hdrs or headers())


def observations(patient="pat_001", hdrs=None):
    return client.get(f"/api/patients/{patient}/lab-observations", headers=hdrs or headers())


def test_nothing_is_charted_before_a_doctor_verifies():
    assert observations().json() == {"items": [], "total": 0}
    assert trend().json() == {"canonical_test_key": "hemoglobin", "items": [], "total": 0}


def test_only_verified_values_appear_sorted_by_date_and_scoped_to_the_patient():
    review("docm_b", "lab_h3", "verify")
    review("docm_a", "lab_h1", "verify")
    review("docm_b", "lab_h2", "flag", flag_reason="Smudged scan")
    review("docm_b", "lab_other", "verify", patient_id="pat_002")

    body = trend().json()
    assert body["canonical_test_key"] == "hemoglobin"
    assert [row["result_id"] for row in body["items"]] == ["lab_h1", "lab_h3"]
    assert [row["observed_on"] for row in body["items"]] == ["2026-09-01", "2026-12-01"]
    assert body["total"] == 2
    assert all(row["patient_id"] == "pat_001" for row in body["items"])
    first = body["items"][0]
    assert first["range_status"] == "below_range" and first["value_number"] == 11.2 and first["unit"] == "g/dL"


def test_a_value_edited_after_verification_leaves_the_trend_until_verified_again():
    review("docm_a", "lab_h1", "verify")
    assert trend().json()["total"] == 1
    review("docm_a", "lab_h1", "correct", version=2, edit={"value_number": 12.1, "unit": "g/dL", "low": 12, "high": 16})
    assert trend().json()["total"] == 0
    assert observations().json()["total"] == 0
    review("docm_a", "lab_h1", "verify", version=3)
    assert trend().json()["items"][0]["value_number"] == 12.1


def test_flagging_a_verified_value_removes_it_from_charts():
    review("docm_a", "lab_h1", "verify")
    review("docm_a", "lab_h1", "flag", version=2, flag_reason="Wrong unit")
    assert observations().json()["total"] == 0


def test_mixed_units_are_refused_not_converted_and_never_echo_values():
    review("docm_b", "lab_h2", "verify")
    review("docm_a", "lab_h1", "correct", edit={"value_number": 112, "unit": "g/L", "low": 120, "high": 160})
    review("docm_a", "lab_h1", "verify", version=2)
    res = trend()
    assert res.status_code == 409 and res.json()["code"] == "UNIT_MISMATCH"
    assert "13.8" not in res.text and "112" not in res.text
    # The per-patient observation list still shows each verified value with its own unit.
    assert observations().json()["total"] == 2


def test_results_without_a_report_date_are_never_charted():
    lab_repo._RESULTS_MEM["docm_c"] = [_row("lab_nodate", "docm_c", "pat_001", "Ferritin", 40, "ng/mL", None, 15, 150)]
    review("docm_c", "lab_nodate", "verify")
    assert trend(test="ferritin").json()["total"] == 0


def test_trend_requires_a_test_parameter_and_unknown_tests_return_an_empty_series():
    missing = client.get("/api/patients/pat_001/lab-trends", headers=headers())
    assert missing.status_code == 400 and missing.json()["code"] == "INVALID_INPUT"
    assert trend(test="unknown_test").json()["total"] == 0


def test_a_patient_can_read_only_their_own_results():
    review("docm_a", "lab_h1", "verify")
    own = headers(role="patient", sub="pat_001", patient_id="pat_001")
    assert observations(hdrs=own).status_code == 200
    assert trend(hdrs=own).json()["total"] == 1
    other = headers(role="patient", sub="pat_002", patient_id="pat_002")
    assert observations(hdrs=other).status_code == 403
    assert trend(hdrs=other).status_code == 403
