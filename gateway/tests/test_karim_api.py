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
from concurrent.futures import ThreadPoolExecutor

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
    from repositories.clinic_store import ClinicRepository
    from services.medical_records.explanations import observation_fingerprint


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
        "observation_fingerprint, created_by) VALUES (%s, %s, %s, 'en', 'Original summary', %s, %s, 'test')",
        (eid, doc_id, w["patient"], Json([{"observation_id": "obs_test", "test_name": "HbA1c"}]),
         observation_fingerprint([])))
    return eid


def timeline(client, headers, **body):
    return client.post("/api/timeline", json={"limit": 500, **body}, headers=headers)


def enqueue_draft(world, entity_type, entity_id):
    return ClinicRepository.add_review_item({
        "entity_type": entity_type, "entity_id": entity_id, "patient_id": world["patient"],
        "title_ar": "Draft for review", "preview_ar": "Original draft",
    })["item_id"]


def decide_queue(client, world, item_id, decision="approve", **body):
    return client.post(f"/api/review-queue/{item_id}/decision", headers=as_doctor(world),
                       json={"decision": decision, **body})


@pytest.mark.parametrize("legacy", [False, True])
def test_queue_approves_submitted_symptom_draft(client, world, legacy):
    symptoms = [{"symptom": "Headache"}]
    submitted = client.post("/api/symptoms/confirm", headers=as_patient(world), json={
        "patient_id": world["patient"], "confirmed_text": "Headache", "symptoms": symptoms,
    })
    assert submitted.status_code == 201, submitted.text
    item_id = submitted.json()["review_item_id"]
    assert run("SELECT entity_id FROM review_queue WHERE item_id = %s", (item_id,)) == (item_id,)
    if legacy:
        run("UPDATE review_queue SET entity_id = %s WHERE item_id = %s", (f"sym_{world['patient']}", item_id))
        run("UPDATE ai_analysis SET result = (result - 'confirmed_symptoms') || %s WHERE analysis_id = %s",
            (Json({"symptoms": symptoms}), item_id))

    pending = client.get("/api/review-queue?status=pending", headers=as_doctor(world))
    assert next(item for item in pending.json()["items"] if item["item_id"] == item_id)["draft_available"] is True
    assert timeline(client, as_patient(world), types=["symptom_report"]).json()["items"] == []
    approved = decide_queue(client, world, item_id)
    assert approved.status_code == 200, approved.text
    assert approved.json()["review_status"] == "approved"
    status, reviewer, result = run("SELECT review_status, reviewed_by, result FROM ai_analysis WHERE analysis_id = %s",
                                   (item_id,))
    assert (status, reviewer) == ("approved", world["doctor"])
    assert result["symptoms" if legacy else "confirmed_symptoms"] == symptoms
    assert "safety" in result
    assert timeline(client, as_patient(world), types=["symptom_report"]).json()["items"][0]["entity_id"] == item_id
    assert decide_queue(client, world, item_id).status_code == 409
    assert run("SELECT count(*) FROM approvals WHERE entity_id = %s", (item_id,)) == (1,)


@pytest.mark.parametrize("kind", ["symptom_report", "clinical_note", "lab_explanation"])
def test_queue_reports_when_the_draft_is_missing(client, world, kind):
    item_id = enqueue_draft(world, kind, _id("missing"))
    response = client.get("/api/review-queue?status=pending", headers=as_doctor(world))
    assert response.status_code == 200, response.text
    item = next(item for item in response.json()["items"] if item["item_id"] == item_id)
    assert item["draft_available"] is False
    assert decide_queue(client, world, item_id).status_code == 404


def test_queue_clinical_note_approval_updates_visit(client, world):
    draft = new_clinical_note(world)
    item_id = enqueue_draft(world, "clinical_note", draft)
    response = decide_queue(client, world, item_id)
    assert response.status_code == 200, response.text
    assert run("SELECT review_status FROM ai_analysis WHERE analysis_id = %s", (draft,)) == ("approved",)
    assert run("SELECT chief_complaint FROM visits WHERE visit_id = %s", (world["visit"],)) == ("Cough",)


def test_queue_edits_clinical_note_fields_and_keeps_rest_of_note(client, world):
    draft = new_clinical_note(world)
    item_id = enqueue_draft(world, "clinical_note", draft)
    response = decide_queue(client, world, item_id, "edit", edited_fields={"plan": "Schedule follow-up"})
    assert response.status_code == 200, response.text
    assert "Schedule follow-up" in response.json()["preview_ar"]
    note, = run("SELECT clinical_notes FROM visits WHERE visit_id = %s", (world["visit"],))
    assert note["plan"] == "Schedule follow-up"
    assert note["complaint"] == "Cough"


def test_queue_refuses_stale_lab_explanation_and_can_reject_it(client, world):
    draft = new_lab_explanation(world)
    item_id = enqueue_draft(world, "lab_explanation", draft)
    run("UPDATE lab_explanation_drafts SET observation_fingerprint = 'stale' WHERE explanation_id = %s", (draft,))
    response = decide_queue(client, world, item_id)
    assert response.status_code == 409, response.text
    assert response.json()["code"] == "EXPLANATION_STALE"
    assert run("SELECT review_status FROM review_queue WHERE item_id = %s", (item_id,)) == ("pending",)
    assert run("SELECT count(*) FROM approvals WHERE entity_id = %s", (draft,)) == (0,)

    rejected = decide_queue(client, world, item_id, "reject", reason="Source results changed")
    assert rejected.status_code == 200, rejected.text
    assert run("SELECT review_status, review_reason FROM lab_explanation_drafts WHERE explanation_id = %s", (draft,)) == (
        "rejected", "Source results changed",
    )


def test_queue_edits_and_approves_current_lab_explanation(client, world):
    draft = new_lab_explanation(world)
    item_id = enqueue_draft(world, "lab_explanation", draft)
    response = decide_queue(client, world, item_id, "edit", edited_text="Reviewed explanation")
    assert response.status_code == 200, response.text
    assert response.json()["review_status"] == "approved"
    assert run("SELECT review_status, text FROM lab_explanation_drafts WHERE explanation_id = %s", (draft,)) == (
        "approved", "Reviewed explanation",
    )


# ---------------- K1: safety check ----------------
def test_confirmation_runs_k1_once_for_retries_and_manual_rechecks(client, world):
    body = {
        "patient_id": world["patient"], "submission_id": str(uuid.uuid4()),
        "confirmed_text": "I have chest pain", "symptoms": [{"symptom": "chest pain"}],
    }
    headers = as_patient(world)
    with ThreadPoolExecutor(max_workers=2) as pool:
        requests = [pool.submit(client.post, "/api/symptoms/confirm", json=body, headers=headers) for _ in range(2)]
        first, retry = [request.result() for request in requests]
    assert first.status_code == retry.status_code == 201, (first.text, retry.text)
    assert first.json() == retry.json()
    assert first.json()["safety"]["priority"] == "urgent"
    source_id = first.json()["review_item_id"]
    alert_id, = run(
        "SELECT alert_id FROM alerts WHERE source_type = 'symptom_report' AND source_id = %s AND rule_id = 'rule_urgent_words_en'",
        (source_id,),
    )
    doctor = as_doctor(world)
    dashboard = client.get("/api/alerts", headers=doctor).json()["alerts"]
    assert [a["alert_id"] for a in dashboard if a["patient_id"] == world["patient"]] == [alert_id]
    checked = client.post("/api/safety-check", headers=doctor, json={"source_type": "symptom_report", "source_id": source_id})
    assert checked.status_code == 200, checked.text
    assert [a["alert_id"] for a in checked.json()["alerts"]] == [alert_id]
    assert run("SELECT count(*) FROM alerts WHERE patient_id = %s", (world["patient"],)) == (1,)
    assert run("SELECT count(*) FROM review_queue WHERE patient_id = %s", (world["patient"],)) == (1,)
    assert run("SELECT count(*) FROM audit_log WHERE entity_id = %s AND action = 'alert_created'", (alert_id,)) == (1,)


@pytest.mark.parametrize(("text", "vitals", "priority"), [
    ("Headache", {}, "routine"),
    ("I have a fever", {}, "elevated"),
    ("ألم شديد بالصدر", {}, "urgent"),
    ("Feeling well", {"bp_systolic": 192}, "urgent"),
])
def test_confirmation_preserves_symptom_and_vital_checks(client, world, text, vitals, priority):
    response = client.post("/api/symptoms/confirm", headers=as_patient(world), json={
        "patient_id": world["patient"], "confirmed_text": text, "symptoms": [], "vitals": vitals,
    })
    assert response.status_code == 201, response.text
    assert response.json()["safety"]["priority"] == priority
    expected_count = 0 if priority == "routine" else 1
    assert run("SELECT count(*) FROM alerts WHERE patient_id = %s", (world["patient"],)) == (expected_count,)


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
