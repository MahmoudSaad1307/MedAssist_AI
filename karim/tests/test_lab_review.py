from psycopg.types.json import Jsonb

from app.config import MEDASSIST_KEY
from app.db import pool

URL = "/webhook/approvals-review"
HEADERS = {"X-MedAssist-Key": MEDASSIST_KEY}
DOCTOR = "doc_003"


def _new_explanation(with_sources: bool = True) -> tuple[str, list[str]]:
    with pool.connection() as conn:
        doc = conn.execute(
            "INSERT INTO documents (patient_id, title, doc_type, file_url) "
            "VALUES ('pat_001', 'Test lab report', 'lab_report', 'https://example.local/test.pdf') "
            "RETURNING document_id"
        ).fetchone()[0]
        obs_ids = []
        for code, name, value in [("glucose", "Glucose", 95), ("hba1c", "HbA1c", 7.1)]:
            obs_ids.append(conn.execute(
                "INSERT INTO observations (patient_id, visit_id, category, code, display_name, "
                "value_numeric, unit, reference_low, reference_high, observed_at) "
                "VALUES ('pat_001', 'visit_0042', 'lab', %s, %s, %s, 'mg/dL', 70, 100, now()) "
                "RETURNING observation_id",
                (code, name, value),
            ).fetchone()[0])
        sections = [{"observation_id": o, "text": f"Explanation for {o}"} for o in obs_ids]
        eid = conn.execute(
            "INSERT INTO lab_explanations (patient_id, document_id, summary_text, sections, observation_ids) "
            "VALUES ('pat_001', %s, 'Summary text', %s, %s::text[]) RETURNING explanation_id",
            (doc, Jsonb(sections), obs_ids if with_sources else []),
        ).fetchone()[0]
    return eid, obs_ids


def _scalar(sql: str, params: tuple):
    with pool.connection() as conn:
        return conn.execute(sql, params).fetchone()[0]


def _review(client, eid, decision="approve", edited_fields=None, reason=None, reviewer=DOCTOR):
    return client.post(URL, headers=HEADERS, json={
        "entity_type": "lab_explanation",
        "entity_id": eid,
        "decision": decision,
        "reviewer_id": reviewer,
        "edited_fields": edited_fields,
        "reason": reason,
    })


def test_approve(client):
    eid, _ = _new_explanation()
    r = _review(client, eid)
    assert r.status_code == 200
    body = r.json()
    assert body["entity_type"] == "lab_explanation"
    assert body["entity_id"] == eid
    assert body["review_status"] == "approved"
    assert body["reviewed_by"] == DOCTOR
    assert _scalar("SELECT review_status FROM lab_explanations WHERE explanation_id = %s", (eid,)) == "approved"
    # decision log and audit record (with the patient) were written
    assert _scalar("SELECT count(*) FROM approvals WHERE entity_type = 'lab_explanation' AND entity_id = %s", (eid,)) == 1
    assert _scalar("SELECT patient_id FROM audit_log WHERE action = 'review_approve' AND entity_id = %s", (eid,)) == "pat_001"


def test_edit_summary_and_one_test_then_approves(client):
    eid, obs = _new_explanation()
    r = _review(client, eid, decision="edit",
                edited_fields={"summary": "New summary", f"test:{obs[0]}": "New text for first test"})
    assert r.status_code == 200
    assert r.json()["review_status"] == "approved"
    assert _scalar("SELECT summary_text FROM lab_explanations WHERE explanation_id = %s", (eid,)) == "New summary"
    assert _scalar("SELECT sections->0->>'text' FROM lab_explanations WHERE explanation_id = %s", (eid,)) == "New text for first test"
    # the other test is untouched
    assert _scalar("SELECT sections->1->>'text' FROM lab_explanations WHERE explanation_id = %s", (eid,)) == f"Explanation for {obs[1]}"


def test_edit_unknown_test_is_400(client):
    eid, _ = _new_explanation()
    r = _review(client, eid, decision="edit", edited_fields={"test:obs_999999": "x"})
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_values_and_sources_are_read_only(client):
    eid, _ = _new_explanation()
    for field in ("value", "observation_ids", "sections"):
        r = _review(client, eid, decision="edit", edited_fields={field: "x"})
        assert r.status_code == 400, field


def test_empty_edit_text_is_400(client):
    eid, _ = _new_explanation()
    r = _review(client, eid, decision="edit", edited_fields={"summary": "   "})
    assert r.status_code == 400


def test_reject_with_reason(client):
    eid, _ = _new_explanation()
    r = _review(client, eid, decision="reject", reason="Explanation is not accurate")
    assert r.status_code == 200
    assert r.json()["review_status"] == "rejected"


def test_reject_without_reason_is_400(client):
    eid, _ = _new_explanation()
    assert _review(client, eid, decision="reject").status_code == 400


def test_already_reviewed_is_409(client):
    eid, _ = _new_explanation()
    assert _review(client, eid).status_code == 200
    r = _review(client, eid)
    assert r.status_code == 409
    assert r.json()["code"] == "ALREADY_REVIEWED"


def test_unknown_explanation_is_404(client):
    r = _review(client, "labx_9999")
    assert r.status_code == 404
    assert r.json()["code"] == "ENTITY_NOT_FOUND"


def test_explanation_without_cited_values_cannot_be_approved(client):
    eid, _ = _new_explanation(with_sources=False)
    r = _review(client, eid)
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_unknown_reviewer_is_400(client):
    eid, _ = _new_explanation()
    assert _review(client, eid, reviewer="doc_999").status_code == 400


def test_audit_event_for_lab_explanation_resolves_patient(client):
    eid, _ = _new_explanation()
    r = client.post("/webhook/audit-log", headers=HEADERS, json={
        "actor": "system", "action": "lab_explanation_generated", "workflow_id": "lab-explain",
        "entity_type": "lab_explanation", "entity_id": eid,
        "model": "cloud-model-name", "prompt_version": "lab_explain_v1",
    })
    assert r.status_code == 200
    assert _scalar("SELECT patient_id FROM audit_log WHERE audit_id = %s", (r.json()["audit_id"],)) == "pat_001"