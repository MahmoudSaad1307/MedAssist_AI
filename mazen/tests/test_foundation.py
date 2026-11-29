"""Rules that hold for every endpoint (api-contract.md 2.1–2.4 and 6.3)."""

import pytest
from fastapi.testclient import TestClient

from app.main import app

ALL_ENDPOINTS = [
    "appointments-parse-intent",  # M1
    "appointments-slots",  # M2
    "appointments-create",  # M3
    "appointments-list",  # M4
    "appointments-cancel",  # M5
    "appointments-reschedule",  # M6
    "preferences-get",  # M7
    "preferences-update",  # M8
    "reminders-list",  # M9
    "reminders-ack",  # M10
    "followups-get",  # M11
    "followups-reply",  # M12
    "followups-doctor-list",  # M13
]


@pytest.mark.parametrize("path", ALL_ENDPOINTS)
def test_no_key_is_401(client, path):
    response = TestClient(app).post(f"/{path}", json={})
    assert response.status_code == 401
    assert response.json() == {"error": "Missing or wrong key", "code": "UNAUTHORIZED"}


@pytest.mark.parametrize("path", ALL_ENDPOINTS)
def test_wrong_key_is_401(client, path):
    response = client.post(f"/{path}", json={}, headers={"X-MedAssist-Key": "wrong"})
    assert response.status_code == 401
    assert response.json()["code"] == "UNAUTHORIZED"


@pytest.mark.parametrize("path", ALL_ENDPOINTS)
def test_empty_body_is_400_invalid_input(client, path):
    response = client.post(f"/{path}", json={})
    assert response.status_code == 400
    body = response.json()
    assert body["code"] == "INVALID_INPUT"
    assert set(body) == {"error", "code", "details"}
    assert body["details"]


def test_no_body_at_all_is_400(client):
    response = client.post("/appointments-create")
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


def test_broken_json_is_400(client):
    response = client.post("/appointments-create", content="{not json", headers={"Content-Type": "application/json"})
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


def test_health_needs_no_key(client):
    assert TestClient(app).get("/health").json() == {"status": "ok"}
