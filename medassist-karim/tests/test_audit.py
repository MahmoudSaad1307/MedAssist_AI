import re

from app.config import MEDASSIST_KEY
from app.db import pool

URL = "/webhook/audit-log"
HEADERS = {"X-MedAssist-Key": MEDASSIST_KEY}

FULL = {
    "actor": "user_001",
    "action": "education_generated",
    "workflow_id": "education-generate",
    "entity_type": "education_content",
    "entity_id": "edu_0001",
    "model": "cloud-model-name",
    "prompt_version": "explain_v1",
}


def test_success_returns_one_object_with_audit_id(client):
    r = client.post(URL, json=FULL, headers=HEADERS)
    assert r.status_code == 200
    body = r.json()
    assert isinstance(body, dict)
    assert set(body.keys()) == {"audit_id"}
    assert re.fullmatch(r"aud_\d{6}", body["audit_id"])


def test_nulls_allowed(client):
    data = {**FULL, "workflow_id": None, "entity_type": None, "entity_id": None,
            "model": None, "prompt_version": None}
    r = client.post(URL, json=data, headers=HEADERS)
    assert r.status_code == 200


def test_empty_body_is_400(client):
    r = client.post(URL, json={}, headers=HEADERS)
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_missing_action_is_400(client):
    data = {k: v for k, v in FULL.items() if k != "action"}
    r = client.post(URL, json=data, headers=HEADERS)
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_wrong_type_is_400(client):
    r = client.post(URL, json={**FULL, "model": 123}, headers=HEADERS)
    assert r.status_code == 400


def test_not_json_is_400(client):
    r = client.post(URL, content="not json", headers={**HEADERS, "Content-Type": "application/json"})
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_no_key_is_401(client):
    r = client.post(URL, json=FULL)
    assert r.status_code == 401
    assert r.json() == {"error": "Missing or wrong key", "code": "UNAUTHORIZED"}


def test_wrong_key_is_401(client):
    r = client.post(URL, json=FULL, headers={"X-MedAssist-Key": "nope"})
    assert r.status_code == 401


def _scalar(sql: str, params: tuple):
    with pool.connection() as conn:
        return conn.execute(sql, params).fetchone()[0]


def test_patient_is_resolved_from_followup(client):
    with pool.connection() as conn:
        fid = conn.execute(
            "INSERT INTO followups (patient_id, visit_id, status, expires_at, answered_at) "
            "VALUES ('pat_001', 'visit_0042', 'answered', now() + interval '1 day', now()) "
            "RETURNING followup_id"
        ).fetchone()[0]
    r = client.post(URL, json={**FULL, "entity_type": "followup", "entity_id": fid}, headers=HEADERS)
    assert r.status_code == 200
    assert _scalar("SELECT patient_id FROM audit_log WHERE audit_id = %s", (r.json()["audit_id"],)) == "pat_001"


def test_patient_stays_empty_for_general_content(client):
    r = client.post(URL, json=FULL, headers=HEADERS)  # education_content, not tied to a patient
    assert r.status_code == 200
    assert _scalar("SELECT patient_id FROM audit_log WHERE audit_id = %s", (r.json()["audit_id"],)) is None


def test_unknown_entity_still_logs(client):
    r = client.post(URL, json={**FULL, "entity_type": "followup", "entity_id": "fu_9999"}, headers=HEADERS)
    assert r.status_code == 200
    assert _scalar("SELECT patient_id FROM audit_log WHERE audit_id = %s", (r.json()["audit_id"],)) is None