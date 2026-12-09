"""Karim's endpoints (K1 safety check, K2 timeline, S4 clinical draft review) against real PostgreSQL.

Skipped unless KARIM_TEST_DATABASE_URL is set, so the normal gateway tests (memory mode) are unaffected.
The database must be migrated to Alembic head (public + sandbox), e.g. a disposable
pgvector/pgvector:pg16 container. Every test creates its own patient/doctor/visit rows, so no demo
seed data is needed. Point it at a LOCAL, disposable database only: rows are inserted.

    KARIM_TEST_DATABASE_URL=postgresql://medassist:medassist_local@localhost:5433/medassist_it
"""
import os
import sys
import uuid

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

DB_URL = os.environ.get("KARIM_TEST_DATABASE_URL", "").strip()
pytestmark = pytest.mark.skipif(not DB_URL, reason="set KARIM_TEST_DATABASE_URL to run the database tests")

if DB_URL:
    import psycopg2
    from psycopg2.extras import Json
    from fastapi.testclient import TestClient

    import database
    from core.auth_utils import create_access_token


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setenv("DATABASE_URL", DB_URL)
    database.close_db_pool()  # a pool from another test may point at a different database
    from main import app
    yield TestClient(app)
    database.close_db_pool()


def _id(prefix):
    return f"{prefix}_{uuid.uuid4().hex[:10]}"


def run(sql, params=()):
    conn = psycopg2.connect(DB_URL)
    try:
        with conn, conn.cursor() as cur:
            cur.execute(sql, params)
            return cur.fetchone() if cur.description else None
    finally:
        conn.close()


@pytest.fixture()
def world():
    """A fresh doctor, patient and visit for each test."""
    doc, pat, visit = _id("doc"), _id("pat"), _id("vis")
    run("INSERT INTO doctors (doctor_id, full_name, specialty) VALUES (%s, 'Dr Test', 'General')", (doc,))
    run("INSERT INTO patients (patient_id, full_name, date_of_birth) VALUES (%s, 'Test Patient', '1990-01-01')", (pat,))
    run("INSERT INTO visits (visit_id, patient_id, doctor_id, reason) VALUES (%s, %s, %s, 'Checkup')", (visit, pat, doc))
    return {"doctor": doc, "patient": pat, "visit": visit}


def token(role, **claims):
    return {"Authorization": "Bearer " + create_access_token(
        {"sub": _id("usr"), "role": role, "patient_id": None, "doctor_id": None, **claims})}


def as_doctor(w):
    return token("doctor", doctor_id=w["doctor"])


def as_admin():
    return token("admin")


def as_patient(w):
    return token("patient", patient_id=w["patient"])


def new_observation(w, test_name="bp_systolic", value=128, flag="normal"):
    oid = _id("obs")
    run("INSERT INTO observations (observation_id, patient_id, test_name, value_num, unit, flag, source, observed_at) "
        "VALUES (%s, %s, %s, %s, 'mmHg', %s, 'manual', now())", (oid, w["patient"], test_name, value, flag))
    return oid


def new_symptom_report(w, text="I have a mild headache"):
    aid = _id("ana")
    run("INSERT INTO ai_analysis (analysis_id, patient_id, kind, language, raw_text, result, model, prompt_version) "
        "VALUES (%s, %s, 'symptom_report', 'en', %s, %s, 'test-model', 'test_v1')",
        (aid, w["patient"], text, Json({"confirmed_symptoms": ["headache"]})))
    return aid


def new_clinical_note(w, complete=True):
    aid = _id("ana")
    note = {"complaint": "Cough", "history": "3 days", "vitals": "BP 120/80", "assessment": "URTI", "plan": "Rest"}
    if not complete:
        note["plan"] = ""
    run("INSERT INTO ai_analysis (analysis_id, patient_id, visit_id, doctor_id, kind, language, raw_text, result) "
        "VALUES (%s, %s, %s, %s, 'clinical_note', 'en', 'dictation', %s)",
        (aid, w["patient"], w["visit"], w["doctor"], Json(note)))
    return aid


def new_lab_explanation(w):
    doc_id, eid = _id("doc"), _id("labx")
    run("INSERT INTO medical_documents (document_id, patient_id, file_name, category, mime_type, object_path, "
        "storage_url, file_url) VALUES (%s, %s, 'test.pdf', 'laboratory', 'application/pdf', 'test/test.pdf', "
        "'https://example.local/test.pdf', 'https://example.local/test.pdf')", (doc_id, w["patient"]))
    run("INSERT INTO lab_explanation_drafts (explanation_id, document_id, patient_id, language, text, sources, "
        "observation_fingerprint, created_by) VALUES (%s, %s, %s, 'en', 'Original summary', %s, 'fp_test', 'test')",
        (eid, doc_id, w["patient"], Json([{"observation_id": "obs_test", "test_name": "HbA1c"}])))
    return eid


def timeline(client, headers, **body):
    return client.post("/api/timeline", json={"limit": 500, **body}, headers=headers)


# ---------------- K1: safety check ----------------
def test_k1_needs_a_signed_in_user(client):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "x"})
    assert r.status_code == 401


def test_k1_bare_service_key_is_rejected(client):
    key = {"X-MedAssist-Key": os.environ.get("MEDASSIST_WEBHOOK_KEY", "dev_local_gateway_key_secret_123")}
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "x"}, headers=key)
    assert r.status_code == 401


def test_k1_high_blood_pressure_raises_one_alert_even_if_called_twice(client, world):
    body = {"source_type": "observation", "source_id": new_observation(world, value=190)}
    first = client.post("/api/safety-check", json=body, headers=as_doctor(world))
    second = client.post("/api/safety-check", json=body, headers=as_admin())
    assert first.status_code == 200 and first.json()["flagged"] is True
    assert first.json()["alerts"][0]["priority"] == "urgent"
    assert [a["alert_id"] for a in second.json()["alerts"]] == [a["alert_id"] for a in first.json()["alerts"]]
    row = run("SELECT patient_name, doctor_id FROM alerts WHERE alert_id = %s", (first.json()["alerts"][0]["alert_id"],))
    assert row == ("Test Patient", world["doctor"])
    actor = run("SELECT actor FROM audit_log WHERE entity_id = %s AND action = 'alert_created'",
                (first.json()["alerts"][0]["alert_id"],))
    assert actor == (world["doctor"],)


def test_k1_normal_value_raises_nothing(client, world):
    r = client.post("/api/safety-check", json={"source_type": "observation",
                    "source_id": new_observation(world, value=120)}, headers=as_doctor(world))
    assert r.status_code == 200 and r.json()["flagged"] is False and r.json()["alerts"] == []


def test_k1_symptom_report_with_chest_pain_flags(client, world):
    r = client.post("/api/safety-check", json={"source_type": "symptom_report",
                    "source_id": new_symptom_report(world, "I have chest pain since morning")}, headers=as_doctor(world))
    assert r.status_code == 200 and r.json()["flagged"] is True


def test_k1_followup_worse_flags_and_missing_fields_fail(client, world):
    ok = client.post("/api/safety-check", json={"source_type": "followup", "source_id": _id("fu"),
                     "patient_id": world["patient"], "answers": [{"question_id": "q1", "choice": "worse"}]},
                     headers=as_doctor(world))
    assert ok.status_code == 200 and ok.json()["flagged"] is True
    bad = client.post("/api/safety-check", json={"source_type": "followup", "source_id": _id("fu")}, headers=as_doctor(world))
    assert bad.status_code == 400 and bad.json()["code"] == "INVALID_INPUT"


def test_k1_errors(client, world):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "nope"}, headers=as_doctor(world))
    assert r.status_code == 404 and r.json()["code"] == "SOURCE_NOT_FOUND"
    assert client.post("/api/safety-check", json={}, headers=as_doctor(world)).status_code == 400


def test_k1_patient_cannot_use_it(client, world):
    r = client.post("/api/safety-check", json={"source_type": "observation", "source_id": "x"}, headers=as_patient(world))
    assert r.status_code == 403


# ---------------- K2: timeline ----------------
def test_k2_needs_a_signed_in_user(client, world):
    assert timeline(client, {}, patient_id=world["patient"], audience="doctor").status_code == 401


def test_k2_doctor_sees_drafts_and_alerts_patient_does_not(client, world):
    aid = new_symptom_report(world, "I have chest pain")
    client.post("/api/safety-check", json={"source_type": "symptom_report", "source_id": aid}, headers=as_doctor(world))
    doc = timeline(client, as_doctor(world), patient_id=world["patient"]).json()
    pat = timeline(client, as_patient(world)).json()
    assert f"symptom_report:{aid}" in {e["event_id"] for e in doc["items"]}
    assert any(e["event_type"] == "alert" for e in doc["items"])
    assert f"symptom_report:{aid}" not in {e["event_id"] for e in pat["items"]}
    assert not any(e["event_type"] in ("alert", "audit", "clinical_note") for e in pat["items"])


def test_k2_symptom_report_appears_for_patient_after_approval(client, world):
    aid = new_symptom_report(world)
    r = client.post("/api/approvals-review", json={"entity_type": "symptom_report", "entity_id": aid,
                    "decision": "approve"}, headers=as_doctor(world))
    assert r.status_code == 200
    pat = timeline(client, as_patient(world)).json()
    assert f"symptom_report:{aid}" in {e["event_id"] for e in pat["items"]}


def test_k2_lab_explanation_hidden_until_approved(client, world):
    eid = new_lab_explanation(world)
    assert f"lab_explanation:{eid}" not in {e["event_id"] for e in timeline(client, as_patient(world)).json()["items"]}
    drafts = {e["event_id"]: e for e in timeline(client, as_doctor(world), patient_id=world["patient"]).json()["items"]}
    assert drafts[f"lab_explanation:{eid}"]["status"] == "draft"
    client.post("/api/approvals-review", json={"entity_type": "lab_explanation", "entity_id": eid,
                "decision": "approve"}, headers=as_doctor(world))
    assert f"lab_explanation:{eid}" in {e["event_id"] for e in timeline(client, as_patient(world)).json()["items"]}


def test_k2_patient_token_is_forced_to_own_record(client, world):
    me = as_patient(world)
    assert timeline(client, me).status_code == 200
    other = timeline(client, me, patient_id=_id("pat"), audience="doctor")
    assert other.status_code == 403
    sneaky = timeline(client, me, audience="doctor").json()
    assert not any(e["event_type"] in ("alert", "audit", "clinical_note") for e in sneaky["items"])


def test_k2_filters_paging_and_errors(client, world):
    h, pid = as_doctor(world), world["patient"]
    only_visits = timeline(client, h, patient_id=pid, types=["visit"]).json()
    assert only_visits["items"] and {e["event_type"] for e in only_visits["items"]} == {"visit"}
    page = timeline(client, h, patient_id=pid, limit=1).json()
    assert len(page["items"]) == 1 and page["total"] >= 1
    assert timeline(client, h).status_code == 400  # doctor must name the patient
    assert timeline(client, h, patient_id="pat_zzz").json()["code"] == "PATIENT_NOT_FOUND"
    assert timeline(client, h, patient_id=pid, types=["nope"]).status_code == 400
    assert timeline(client, h, patient_id=pid, from_date="2026-12-01", to_date="2026-01-01").status_code == 400


# ---------------- S4: review of clinical drafts ----------------
def review(client, headers, etype, eid, decision, **extra):
    body = {"entity_type": etype, "entity_id": eid, "decision": decision, "edited_fields": None, "reason": None, **extra}
    return client.post("/api/approvals-review", json=body, headers=headers)


def test_review_approve_updates_draft_then_409(client, world):
    aid = new_symptom_report(world)
    first = review(client, as_doctor(world), "symptom_report", aid, "approve")
    assert first.status_code == 200 and first.json()["review_status"] == "approved"
    assert set(first.json()) == {"entity_type", "entity_id", "review_status", "reviewed_by", "reviewed_at"}
    assert run("SELECT review_status, reviewed_by FROM ai_analysis WHERE analysis_id = %s", (aid,)) == ("approved", world["doctor"])
    assert review(client, as_doctor(world), "symptom_report", aid, "approve").status_code == 409


def test_review_reject_needs_reason_and_unknown_is_404(client, world):
    h, aid = as_doctor(world), new_symptom_report(world)
    assert review(client, h, "symptom_report", aid, "reject").status_code == 400
    ok = review(client, h, "symptom_report", aid, "reject", reason="Not accurate")
    assert ok.status_code == 200 and ok.json()["review_status"] == "rejected"
    assert run("SELECT reject_reason FROM ai_analysis WHERE analysis_id = %s", (aid,)) == ("Not accurate",)
    assert review(client, h, "symptom_report", "ana_missing", "approve").status_code == 404
    assert review(client, h, "weird_type", "x", "approve").status_code == 400


def test_review_clinical_note_updates_visit_and_validates(client, world):
    h = as_doctor(world)
    incomplete = new_clinical_note(world, complete=False)
    assert review(client, h, "clinical_note", incomplete, "approve").status_code == 400
    assert run("SELECT review_status FROM ai_analysis WHERE analysis_id = %s", (incomplete,)) == ("pending",)
    fixed = review(client, h, "clinical_note", incomplete, "edit", edited_fields={"plan": "Fluids and rest"})
    assert fixed.status_code == 200
    assert run("SELECT chief_complaint, clinical_notes->>'plan' FROM visits WHERE visit_id = %s",
               (world["visit"],)) == ("Cough", "Fluids and rest")


def test_review_clinical_note_only_by_the_visit_doctor(client, world):
    other = _id("doc")
    run("INSERT INTO doctors (doctor_id, full_name, specialty) VALUES (%s, 'Dr Other', 'General')", (other,))
    r = review(client, token("doctor", doctor_id=other), "clinical_note", new_clinical_note(world), "approve")
    assert r.status_code == 403


def test_review_lab_explanation_edit_then_409(client, world):
    h, eid = as_doctor(world), new_lab_explanation(world)
    edited = review(client, h, "lab_explanation", eid, "edit", edited_fields={"summary": "Better summary"})
    assert edited.status_code == 200 and edited.json()["review_status"] == "approved"
    assert run("SELECT text, review_status FROM lab_explanation_drafts WHERE explanation_id = %s", (eid,)) == \
        ("Better summary", "approved")
    assert review(client, h, "lab_explanation", eid, "approve").status_code == 409


def test_review_identity_comes_from_the_token(client, world):
    aid = new_symptom_report(world)
    r = review(client, as_doctor(world), "symptom_report", aid, "approve", reviewer_id="doc_someone_else")
    assert r.status_code == 200 and r.json()["reviewed_by"] == world["doctor"]
    assert review(client, as_patient(world), "symptom_report", new_symptom_report(world), "approve").status_code == 403
    assert review(client, as_admin(), "symptom_report", new_symptom_report(world), "approve").status_code == 403
    assert review(client, {}, "symptom_report", new_symptom_report(world), "approve").status_code == 401
