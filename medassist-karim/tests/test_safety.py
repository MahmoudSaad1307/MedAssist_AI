from app.config import MEDASSIST_KEY
from app.db import pool

URL = "/webhook/safety-check"
HEADERS = {"X-MedAssist-Key": MEDASSIST_KEY}


def _new_followup(answers: list[tuple]) -> str:
    """answers: (question_id, input_method, choice, text)"""
    with pool.connection() as conn:
        fid = conn.execute(
            "INSERT INTO followups (patient_id, visit_id, status, expires_at, answered_at) "
            "VALUES ('pat_001', 'visit_0042', 'answered', now() + interval '1 day', now()) "
            "RETURNING followup_id"
        ).fetchone()[0]
        for q, method, choice, text in answers:
            conn.execute(
                "INSERT INTO followup_answers (followup_id, question_id, input_method, choice, text) "
                "VALUES (%s, %s, %s, %s, %s)",
                (fid, q, method, choice, text),
            )
    return fid


def _new_observation(value: float) -> str:
    with pool.connection() as conn:
        return conn.execute(
            "INSERT INTO observations (patient_id, visit_id, category, code, display_name, "
            "value_numeric, unit, reference_low, reference_high, observed_at) "
            "VALUES ('pat_001', 'visit_0042', 'vital', 'bp_systolic', 'Systolic pressure', "
            "%s, 'mmHg', 90, 120, now()) RETURNING observation_id",
            (value,),
        ).fetchone()[0]


def _scalar(sql: str, params: tuple):
    with pool.connection() as conn:
        return conn.execute(sql, params).fetchone()[0]


def _check(client, source_type, source_id):
    return client.post(URL, headers=HEADERS, json={"source_type": source_type, "source_id": source_id})


def test_urgent_followup_creates_alerts(client):
    fid = _new_followup([
        ("q1", "choice", "worse", None),
        ("q2", "text", None, "I fainted yesterday"),
    ])
    r = _check(client, "followup", fid)
    assert r.status_code == 200
    body = r.json()
    assert set(body.keys()) == {"source_type", "source_id", "patient_id", "flagged", "alerts"}
    assert body["patient_id"] == "pat_001"
    assert body["flagged"] is True
    assert {a["severity"] for a in body["alerts"]} == {"medium", "high"}
    for a in body["alerts"]:
        assert set(a.keys()) == {"alert_id", "severity", "reason", "detected_by", "status"}
        assert a["detected_by"] == "rule"
        assert a["status"] == "open"


def test_calling_twice_does_not_duplicate_alerts(client):
    fid = _new_followup([("q1", "choice", "worse", None)])
    first = _check(client, "followup", fid).json()
    second = _check(client, "followup", fid).json()
    assert [a["alert_id"] for a in first["alerts"]] == [a["alert_id"] for a in second["alerts"]]
    n = _scalar("SELECT count(*) FROM alerts WHERE source_type = 'followup' AND source_id = %s", (fid,))
    assert n == len(first["alerts"])


def test_non_urgent_followup_is_not_flagged(client):
    fid = _new_followup([
        ("q1", "choice", "better", None),
        ("q2", "text", None, "Feeling fine"),
    ])
    body = _check(client, "followup", fid).json()
    assert body["flagged"] is False
    assert body["alerts"] == []


def test_critical_observation_creates_alert_and_audit(client):
    oid = _new_observation(190)
    r = _check(client, "observation", oid)
    assert r.status_code == 200
    body = r.json()
    assert body["flagged"] is True
    assert [a["severity"] for a in body["alerts"]] == ["critical"]
    alert_id = body["alerts"][0]["alert_id"]
    patient = _scalar(
        "SELECT patient_id FROM audit_log WHERE action = 'alert_created' AND entity_id = %s", (alert_id,)
    )
    assert patient == "pat_001"


def test_normal_observation_is_not_flagged(client):
    oid = _new_observation(128)
    body = _check(client, "observation", oid).json()
    assert body["flagged"] is False
    assert body["alerts"] == []


def test_unknown_followup_is_404(client):
    r = _check(client, "followup", "fu_9999")
    assert r.status_code == 404
    assert r.json()["code"] == "SOURCE_NOT_FOUND"


def test_unknown_observation_is_404(client):
    r = _check(client, "observation", "obs_999999")
    assert r.status_code == 404
    assert r.json()["code"] == "SOURCE_NOT_FOUND"


def test_bad_source_type_is_400(client):
    r = _check(client, "reminder", "rem_0001")
    assert r.status_code == 400
    assert r.json()["code"] == "INVALID_INPUT"


def test_empty_body_is_400(client):
    r = client.post(URL, json={}, headers=HEADERS)
    assert r.status_code == 400


def test_no_key_is_401(client):
    r = client.post(URL, json={"source_type": "followup", "source_id": "fu_0001"})
    assert r.status_code == 401