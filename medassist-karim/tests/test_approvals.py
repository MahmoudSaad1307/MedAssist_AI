import re

import pytest

from app.config import MEDASSIST_KEY
from app.db import pool

URL = "/webhook/approvals-review"
HEADERS = {"X-MedAssist-Key": MEDASSIST_KEY}
DOCTOR = "doc_003"
ISO = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}[+-]\d{2}:\d{2}$")


# ---------- helpers: create fresh pending items ----------

def _new_education(with_source: bool = True) -> str:
    with pool.connection() as conn:
        cid = conn.execute(
            "INSERT INTO education_content (topic, language, title, text, audio_transcript) "
            "VALUES ('test-topic', 'en', 'Test title', 'Test text', 'Test transcript') "
            "RETURNING content_id"
        ).fetchone()[0]
        if with_source:
            conn.execute(
                "INSERT INTO education_sources (content_id, document_id, chunk_id, page, passage_text, position) "
                "VALUES (%s, 'kdoc_0001', 'chunk_000123', 14, 'Example passage', 1)",
                (cid,),
            )
    return cid


def _new_followup_summary() -> str:
    with pool.connection() as conn:
        fid = conn.execute(
            "INSERT INTO followups (patient_id, visit_id, status, expires_at, answered_at) "
            "VALUES ('pat_001', 'visit_0042', 'answered', now() + interval '1 day', now()) "
            "RETURNING followup_id"
        ).fetchone()[0]
        conn.execute(
            "INSERT INTO ai_analysis (entity_type, entity_id, kind, summary_text, trend, flagged) "
            "VALUES ('followup', %s, 'followup_summary', 'Original summary', 'same', false)",
            (fid,),
        )
    return fid


def _scalar(sql: str, params: tuple):
    with pool.connection() as conn:
        return conn.execute(sql, params).fetchone()[0]


def _review(client, entity_type, entity_id, decision="approve", reviewer_id=DOCTOR,
            edited_fields=None, reason=None, headers=HEADERS):
    return client.post(URL, headers=headers, json={
        "entity_type": entity_type,
        "entity_id": entity_id,
        "decision": decision,
        "reviewer_id": reviewer_id,
        "edited_fields": edited_fields,
        "reason": reason,
    })


# ---------- success cases ----------

def test_approve_education(client):
    cid = _new_education()
    r = _review(client, "education_content", cid)
    assert r.status_code == 200
    body = r.json()
    assert set(body.keys()) == {"entity_type", "entity_id", "review_status", "reviewed_by", "reviewed_at"}
    assert body["entity_type"] == "education_content"
    assert body["entity_id"] == cid
    assert body["review_status"] == "approved"
    assert body["reviewed_by"] == DOCTOR
    assert ISO.match(body["reviewed_at"])
    assert _scalar("SELECT review_status FROM education_content WHERE content_id = %s", (cid,)) == "approved"


def test_approval_writes_audit_record(client):
    cid = _new_education()
    assert _review(client, "education_content", cid).status_code == 200
    n = _scalar("SELECT count(*) FROM audit_log WHERE action = 'review_approve' AND entity_id = %s", (cid,))
    assert n == 1


def test_reject_with_reason(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="reject", reason="Not accurate enough")
    assert r.status_code == 200
    assert r.json()["review_status"] == "rejected"


def test_edit_education_saves_changes_and_approves(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="edit", edited_fields={"text": "Corrected text"})
    assert r.status_code == 200
    assert r.json()["review_status"] == "approved"
    assert _scalar("SELECT text FROM education_content WHERE content_id = %s", (cid,)) == "Corrected text"


def test_edit_followup_summary(client):
    fid = _new_followup_summary()
    r = _review(client, "followup_summary", fid, decision="edit", edited_fields={"ai_summary": "Corrected summary"})
    assert r.status_code == 200
    assert r.json()["review_status"] == "approved"
    assert _scalar(
        "SELECT summary_text FROM ai_analysis WHERE entity_type = 'followup' AND entity_id = %s", (fid,)
    ) == "Corrected summary"


def test_approve_followup_summary(client):
    fid = _new_followup_summary()
    r = _review(client, "followup_summary", fid)
    assert r.status_code == 200
    assert r.json()["review_status"] == "approved"


# ---------- error cases ----------

def test_already_reviewed_is_409(client):
    cid = _new_education()
    assert _review(client, "education_content", cid).status_code == 200
    r = _review(client, "education_content", cid)
    assert r.status_code == 409
    assert r.json()["code"] == "ALREADY_REVIEWED"


def test_unknown_entity_is_404(client):
    r = _review(client, "education_content", "edu_9999")
    assert r.status_code == 404
    assert r.json()["code"] == "ENTITY_NOT_FOUND"


def test_unknown_reviewer_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, reviewer_id="doc_999")
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_approve_without_sources_is_blocked(client):
    cid = _new_education(with_source=False)
    r = _review(client, "education_content", cid)
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_reject_without_reason_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="reject")
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_edit_without_fields_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="edit")
    assert r.status_code == 400


def test_edit_with_disallowed_field_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="edit", edited_fields={"nonsense": "x"})
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_edited_fields_on_approve_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, edited_fields={"text": "x"})
    assert r.status_code == 400


def test_bad_decision_is_400(client):
    cid = _new_education()
    r = _review(client, "education_content", cid, decision="maybe")
    assert r.status_code == 400


def test_empty_body_is_400(client):
    r = client.post(URL, json={}, headers=HEADERS)
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_no_key_is_401(client):
    r = client.post(URL, json={})
    assert r.status_code == 401
    assert r.json() == {"error": "Missing or wrong key", "code": "UNAUTHORIZED"}