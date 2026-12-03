from app.config import MEDASSIST_KEY
from app.db import pool

URL = "/webhook/timeline"
HEADERS = {"X-MedAssist-Key": MEDASSIST_KEY}
ITEM_KEYS = {"event_id", "event_type", "event_at", "title", "detail", "status", "entity_type", "entity_id"}


def _timeline(client, **overrides):
    body = {"patient_id": "pat_001", "audience": "doctor", "limit": 500}
    body.update(overrides)
    return client.post(URL, headers=HEADERS, json=body)


def _new_explanation() -> str:
    """A pending lab explanation that cites one value, so it can be approved."""
    from psycopg.types.json import Jsonb
    with pool.connection() as conn:
        doc = conn.execute(
            "INSERT INTO documents (patient_id, title, doc_type, file_url) "
            "VALUES ('pat_001', 'Timeline test report', 'lab_report', 'https://example.local/t.pdf') "
            "RETURNING document_id"
        ).fetchone()[0]
        obs = conn.execute(
            "INSERT INTO observations (patient_id, visit_id, category, code, display_name, value_numeric, "
            "unit, reference_low, reference_high, observed_at) "
            "VALUES ('pat_001', 'visit_0042', 'lab', 'glucose', 'Glucose', 95, 'mg/dL', 70, 100, now()) "
            "RETURNING observation_id"
        ).fetchone()[0]
        return conn.execute(
            "INSERT INTO lab_explanations (patient_id, document_id, summary_text, sections, observation_ids) "
            "VALUES ('pat_001', %s, 'Summary', %s, %s::text[]) RETURNING explanation_id",
            (doc, Jsonb([{"observation_id": obs, "text": "Text"}]), [obs]),
        ).fetchone()[0]


# ---------- what a doctor sees ----------

def test_doctor_timeline_shape_and_content(client):
    r = _timeline(client)
    assert r.status_code == 200
    body = r.json()
    assert set(body.keys()) == {"items", "total"}
    assert body["items"]
    for item in body["items"]:
        assert set(item.keys()) == ITEM_KEYS
    types = {i["event_type"] for i in body["items"]}
    assert {"visit", "appointment", "lab", "vital", "medication", "followup"} <= types


def test_doctor_sees_alerts_and_audit_events(client):
    for event_type in ("alert", "audit"):
        body = _timeline(client, types=[event_type]).json()
        assert body["total"] >= 1, event_type
        assert all(i["event_type"] == event_type for i in body["items"])


def test_lab_events_carry_their_value(client):
    items = _timeline(client, types=["lab"]).json()["items"]
    assert items
    assert all(i["detail"] for i in items)          # every lab event shows its value
    hba1c = {i["detail"] for i in items if i["title"] == "HbA1c"}
    assert "7.8 %" in hba1c                          # seeded visit_0041 result
    assert "7.1 %" in hba1c                          # seeded visit_0042 result

# ---------- what a patient sees ----------

def test_patient_never_sees_alerts_or_audit(client):
    body = _timeline(client, audience="patient", types=["alert", "audit"]).json()
    assert body == {"items": [], "total": 0}
    everything = _timeline(client, audience="patient").json()["items"]
    assert not {"alert", "audit"} & {i["event_type"] for i in everything}


def test_patient_only_sees_approved_ai_content(client):
    items = _timeline(client, audience="patient", types=["ai_summary", "lab_explanation"], order="desc").json()["items"]
    assert all(i["status"] == "approved" for i in items)


def test_explanation_is_hidden_from_patient_until_approved(client):
    eid = _new_explanation()
    event_id = f"lab_explanation:{eid}"

    doctor_items = _timeline(client, types=["lab_explanation"], order="desc").json()["items"]
    mine = [i for i in doctor_items if i["event_id"] == event_id]
    assert len(mine) == 1
    assert mine[0]["status"] == "draft"

    patient_items = _timeline(client, audience="patient", types=["lab_explanation"], order="desc").json()["items"]
    assert event_id not in [i["event_id"] for i in patient_items]

    r = client.post("/webhook/approvals-review", headers=HEADERS, json={
        "entity_type": "lab_explanation", "entity_id": eid, "decision": "approve",
        "reviewer_id": "doc_003", "edited_fields": None, "reason": None,
    })
    assert r.status_code == 200

    patient_items = _timeline(client, audience="patient", types=["lab_explanation"], order="desc").json()["items"]
    mine = [i for i in patient_items if i["event_id"] == event_id]
    assert len(mine) == 1
    assert mine[0]["status"] == "approved"


# ---------- filters, order, paging ----------

def test_order_asc_and_desc(client):
    asc = [i["event_at"] for i in _timeline(client, order="asc").json()["items"]]
    desc = [i["event_at"] for i in _timeline(client, order="desc").json()["items"]]
    assert asc == sorted(asc)
    assert desc == sorted(desc, reverse=True)


def test_type_filter(client):
    items = _timeline(client, types=["visit"]).json()["items"]
    assert items
    assert all(i["event_type"] == "visit" for i in items)


def test_date_range_filter(client):
    body = _timeline(client, from_date="2026-09-01", to_date="2026-09-30").json()
    assert body["items"]
    for i in body["items"]:
        assert "2026-09-01" <= i["event_at"][:10] <= "2026-09-30"
    assert "visit:visit_0041" in [i["event_id"] for i in body["items"]]


def test_paging(client):
    first = _timeline(client, limit=2, offset=0).json()
    second = _timeline(client, limit=2, offset=2).json()
    assert len(first["items"]) == 2
    assert first["total"] == second["total"] >= 4
    assert not {i["event_id"] for i in first["items"]} & {i["event_id"] for i in second["items"]}


# ---------- errors ----------

def test_unknown_patient_is_404(client):
    r = _timeline(client, patient_id="pat_999")
    assert r.status_code == 404
    assert r.json()["code"] == "PATIENT_NOT_FOUND"


def test_bad_inputs_are_400(client):
    bad = [
        {"audience": "admin"},
        {"types": ["nonsense"]},
        {"types": []},
        {"from_date": "11/04/2026"},
        {"from_date": "2026-13-01"},
        {"from_date": "2026-10-01", "to_date": "2026-09-01"},
        {"order": "newest"},
        {"limit": 0},
        {"limit": 501},
        {"limit": "10"},
        {"offset": -1},
    ]
    for overrides in bad:
        r = _timeline(client, **overrides)
        assert r.status_code == 400, overrides
        assert r.json()["code"] == "INVALID_INPUT", overrides


def test_empty_body_is_400(client):
    assert client.post(URL, json={}, headers=HEADERS).status_code == 400


def test_no_key_is_401(client):
    r = client.post(URL, json={"patient_id": "pat_001", "audience": "doctor"})
    assert r.status_code == 401