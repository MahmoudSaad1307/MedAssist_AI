"""Karim's endpoints against a real local PostgreSQL (migrations 001-003, 04, 005, 06 loaded).

Skipped unless KARIM_TEST_DATABASE_URL is set, so the normal gateway tests (memory mode) are unaffected.
The tests insert rows, so point it at a LOCAL database only.
    KARIM_TEST_DATABASE_URL=postgresql://medassist:medassist_local@localhost:5432/medassist
"""
import os
import sys
import uuid

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

DB_URL = os.environ.get("KARIM_TEST_DATABASE_URL")
pytestmark = pytest.mark.skipif(not DB_URL, reason="set KARIM_TEST_DATABASE_URL to run the database tests")

if DB_URL:
    import psycopg2
    from psycopg2.extras import Json
    from fastapi.testclient import TestClient

    import database
    from core.auth_utils import create_access_token
    from main import app

KEY = {"X-MedAssist-Key": os.environ.get("MEDASSIST_WEBHOOK_KEY", "dev_local_gateway_key_secret_123")}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setattr(database, "DATABASE_URL", DB_URL)
    return TestClient(app)


def _id(prefix):
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def run(sql, params=()):
    conn = psycopg2.connect(DB_URL)
    try:
        with conn, conn.cursor() as cur:
            cur.execute(sql, params)
    finally:
        conn.close()


def new_observation(test_name="bp_systolic", value=128, flag="normal", patient="pat_001"):
    oid = _id("obs")
    run("INSERT INTO observations (observation_id, patient_id, test_name, value_num, unit, flag, source, observed_at) "
        "VALUES (%s, %s, %s, %s, 'mmHg', %s, 'manual', now())", (oid, patient, test_name, value, flag))
    return oid


def new_symptom_report(text="I have a mild headache", patient="pat_001"):
    aid = _id("ana")
    run("INSERT INTO ai_analysis (analysis_id, patient_id, kind, language, raw_text, result, model, prompt_version) "
        "VALUES (%s, %s, 'symptom_report', 'en', %s, %s, 'test-model', 'test_v1')",
        (aid, patient, text, Json({"confirmed_symptoms": ["headache"]})))
    return aid


def new_lab_explanation(with_citations=True, patient="pat_001"):
    doc_id, eid = _id("doc"), _id("labx")
    run("INSERT INTO medical_documents (document_id, patient_id, file_name, category, mime_type, object_path, "
        "storage_url, file_url) VALUES (%s, %s, 'test.pdf', 'laboratory', 'application/pdf', 'test/test.pdf', "
        "'https://example.local/test.pdf', 'https://example.local/test.pdf')", (doc_id, patient))
    run("INSERT INTO lab_explanation_drafts (explanation_id, document_id, patient_id, language, summary_text, citations) "
        "VALUES (%s, %s, %s, 'en', 'Original summary', %s)",
        (eid, doc_id, patient, Json([{"observation_id": "obs_test", "test_name": "HbA1c"}] if with_citations else [])))
    return eid


def token(role, **claims):
    return {"Authorization": "Bearer " + create_access_token({"sub": "u1", "role": role, **claims})}


# ---------------- K1: safety check ----------------
def test_k1_needs_credentials(client):
    assert client.post("/api/safety-check", json={"source_type": "observation", "source_id": "x"}).status_code == 401


def test_k1_high_blood_pressure_raises_one_alert_even_if_called_twice(client):
    oid = new_observation(value=190)
    body = {"source_type": "observation", "source_id": oid}
    first = client.post("/api/safety-check", json=body, headers=KEY)
    second = client.post("/api/safety-check", json=body, headers=KEY)
    assert first.status_code == 200 and first.json()["flagged"] is True
    assert first.json()["alerts"][0]["priority"] == "urgent"
    assert [a["alert_id"] for a in second.json()["alerts"]] == [a["alert_id"] for a in first.json()["alerts"]]


def test_k1_normal_value_raises_nothing(client):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": new_observation(value=120)}, headers=KEY)
    assert r.status_code == 200 and r.json()["flagged"] is False and r.json()["alerts"] == []


def test_k1_symptom_report_with_chest_pain_flags(client):
    r = client.post("/api/safety-check", json={"source_type": "symptom_report",
                    "source_id": new_symptom_report("I have chest pain since morning")}, headers=KEY)
    assert r.status_code == 200 and r.json()["flagged"] is True


def test_k1_followup_worse_flags_and_missing_fields_fail(client):
    ok = client.post("/api/safety-check", json={"source_type": "followup", "source_id": _id("fu"), "patient_id": "pat_001",
                     "answers": [{"question_id": "q1", "choice": "worse"}]}, headers=KEY)
    assert ok.status_code == 200 and ok.json()["flagged"] is True
    bad = client.post("/api/safety-check", json={"source_type": "followup", "source_id": _id("fu")}, headers=KEY)
    assert bad.status_code == 400 and bad.json()["code"] == "INVALID_INPUT"


def test_k1_errors(client):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "nope"}, headers=KEY)
    assert r.status_code == 404 and r.json()["code"] == "SOURCE_NOT_FOUND"
    assert client.post("/api/safety-check", json={}, headers=KEY).status_code == 400


def test_k1_patient_cannot_use_it(client):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "x"},
                    headers=token("patient", patient_id="pat_001"))
    assert r.status_code == 403


# ---------------- K2: timeline ----------------
def test_k2_doctor_sees_drafts_and_alerts_patient_does_not(client):
    aid = new_symptom_report("I have chest pain")
    client.post("/api/safety-check", json={"source_type": "symptom_report", "source_id": aid}, headers=KEY)
    doc = client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "doctor", "limit": 500}, headers=KEY).json()
    pat = client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "patient", "limit": 500}, headers=KEY).json()
    assert f"symptom_report:{aid}" in {e["event_id"] for e in doc["items"]}
    assert any(e["event_type"] == "alert" for e in doc["items"])
    assert f"symptom_report:{aid}" not in {e["event_id"] for e in pat["items"]}
    assert not any(e["event_type"] in ("alert", "audit", "clinical_note") for e in pat["items"])


def test_k2_symptom_report_appears_for_patient_after_approval(client):
    aid = new_symptom_report()
    r = client.post("/api/approvals-review", json={"entity_type": "symptom_report", "entity_id": aid,
                    "decision": "approve", "reviewer_id": "doc_003"}, headers=KEY)
    assert r.status_code == 200
    pat = client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "patient", "limit": 500}, headers=KEY).json()
    assert f"symptom_report:{aid}" in {e["event_id"] for e in pat["items"]}


def test_k2_patient_token_is_forced_to_own_record(client):
    me = token("patient", patient_id="pat_001")
    assert client.post("/api/timeline", json={}, headers=me).status_code == 200
    other = client.post("/api/timeline", json={"patient_id": "pat_002", "audience": "doctor"}, headers=me)
    assert other.status_code == 403
    sneaky = client.post("/api/timeline", json={"audience": "doctor"}, headers=me).json()
    assert not any(e["event_type"] in ("alert", "audit", "clinical_note") for e in sneaky["items"])


def test_k2_filters_paging_and_errors(client):
    only_visits = client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "doctor", "types": ["visit"]}, headers=KEY).json()
    assert only_visits["items"] and {e["event_type"] for e in only_visits["items"]} == {"visit"}
    page = client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "doctor", "limit": 1}, headers=KEY).json()
    assert len(page["items"]) == 1 and page["total"] >= 1
    assert client.post("/api/timeline", json={"patient_id": "pat_zzz", "audience": "doctor"}, headers=KEY).json()["code"] == "PATIENT_NOT_FOUND"
    assert client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "doctor", "types": ["nope"]}, headers=KEY).status_code == 400
    assert client.post("/api/timeline", json={"patient_id": "pat_001", "audience": "doctor",
                       "from_date": "2026-12-01", "to_date": "2026-01-01"}, headers=KEY).status_code == 400


# ---------------- S4: review of clinical drafts ----------------
def review(client, etype, eid, decision, **extra):
    body = {"entity_type": etype, "entity_id": eid, "decision": decision, "reviewer_id": "doc_003",
            "edited_fields": None, "reason": None, **extra}
    return client.post("/api/approvals-review", json=body, headers=KEY)


def test_review_approve_then_409(client):
    aid = new_symptom_report()
    first = review(client, "symptom_report", aid, "approve")
    assert first.status_code == 200 and first.json()["review_status"] == "approved"
    assert set(first.json()) == {"entity_type", "entity_id", "review_status", "reviewed_by", "reviewed_at"}
    assert review(client, "symptom_report", aid, "approve").status_code == 409


def test_review_reject_needs_reason_and_unknown_is_404(client):
    aid = new_symptom_report()
    assert review(client, "symptom_report", aid, "reject").status_code == 400
    ok = review(client, "symptom_report", aid, "reject", reason="Not accurate")
    assert ok.status_code == 200 and ok.json()["review_status"] == "rejected"
    assert review(client, "symptom_report", "ana_missing", "approve").status_code == 404
    assert review(client, "weird_type", "x", "approve").status_code == 400


def test_review_lab_explanation_citations_and_edit(client):
    no_cites = new_lab_explanation(with_citations=False)
    assert review(client, "lab_explanation", no_cites, "approve").status_code == 400
    good = new_lab_explanation()
    edited = review(client, "lab_explanation", good, "edit", edited_fields={"summary": "Better summary"})
    assert edited.status_code == 200 and edited.json()["review_status"] == "approved"
    assert review(client, "lab_explanation", good, "approve").status_code == 409


def test_review_doctor_token_reviews_as_themselves(client):
    aid = new_symptom_report()
    r = client.post("/api/approvals-review", json={"entity_type": "symptom_report", "entity_id": aid,
                    "decision": "approve", "reviewer_id": "doc_004"}, headers=token("doctor", doctor_id="doc_003"))
    assert r.status_code == 200 and r.json()["reviewed_by"] == "doc_003"
    assert client.post("/api/approvals-review", json={"entity_type": "symptom_report", "entity_id": aid,
                       "decision": "approve"}, headers=token("patient", patient_id="pat_001")).status_code == 403
