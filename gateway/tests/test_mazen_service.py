"""M1–M13 through Mazen's Python service (MAZEN_SERVICE_URL), and S4 for follow-up summaries."""

import os
import sys

import httpx
import pytest
from fastapi.responses import JSONResponse
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from main import app  # noqa: E402
from clients import mazen_client  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402

AUTH_HEADERS = {"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}
SERVICE = "http://mazen-service:8100"
client = TestClient(app)
_RealAsyncClient = httpx.AsyncClient


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    reset_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MAZEN_SERVICE_URL", SERVICE)
    monkeypatch.delenv("MAZEN_SERVICE_KEY", raising=False)


def service_answers(monkeypatch, handler):
    """Mazen's service, as httpx sees it: every request goes to handler, which returns the response."""
    calls = []

    def recording(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        return handler(request)

    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kwargs: _RealAsyncClient(transport=httpx.MockTransport(recording), **kwargs)
    )
    return calls


def test_m1_to_m13_go_to_mazens_service_with_the_contract_body_and_key(monkeypatch):
    calls = service_answers(monkeypatch, lambda request: httpx.Response(200, json={"items": [], "total": 0}))

    res = client.get(
        "/api/appointments/slots",
        params={"date_from": "2026-12-05", "date_to": "2026-12-11", "doctor_id": "doc_003"},
        headers=AUTH_HEADERS,
    )

    assert res.status_code == 200
    assert res.json() == {"items": [], "total": 0}
    [request] = calls
    assert str(request.url) == f"{SERVICE}/appointments-slots"
    assert request.headers["X-MedAssist-Key"] == "dev_local_gateway_key_secret_123"
    assert request.read() == (
        b'{"date_from":"2026-12-05","date_to":"2026-12-11","time_of_day":"any","doctor_id":"doc_003"}'
    )


def test_the_services_errors_come_back_unchanged(monkeypatch):
    taken = {"error": "Slot already taken", "code": "SLOT_TAKEN"}
    calls = service_answers(monkeypatch, lambda request: httpx.Response(409, json=taken))

    res = client.post(
        "/api/appointments", json={"patient_id": "pat_001", "slot_id": "slot_x", "reason_text": None}, headers=AUTH_HEADERS
    )

    assert res.status_code == 409
    assert res.json() == taken
    assert str(calls[0].url) == f"{SERVICE}/appointments-create"


def test_a_service_that_cannot_be_reached_is_503(monkeypatch):
    def down(request):
        raise httpx.ConnectError("connection refused", request=request)

    service_answers(monkeypatch, down)
    res = client.get("/api/reminders", params={"patient_id": "pat_001"}, headers=AUTH_HEADERS)
    assert res.status_code == 503
    assert res.json()["code"] == "AI_UNAVAILABLE"


def test_without_the_service_url_they_still_go_to_n8n(monkeypatch):
    monkeypatch.delenv("MAZEN_SERVICE_URL")
    forwarded = []

    async def fake_n8n(webhook_path, payload):
        forwarded.append((webhook_path, payload))
        return JSONResponse(status_code=200, content={"items": [], "total": 0})

    monkeypatch.setattr(mazen_client, "forward_to_n8n", fake_n8n)
    res = client.get("/api/appointments", params={"patient_id": "pat_001"}, headers=AUTH_HEADERS)

    assert res.status_code == 200
    assert forwarded == [("appointments-list", {"patient_id": "pat_001", "status": None})]


# ---------- S4 for follow-up summaries ----------


def review(decision="approve", entity_id="fu_0007", **extra):
    return client.post(
        "/api/approvals",
        json={"entity_type": "followup_summary", "entity_id": entity_id, "decision": decision,
              "reviewer_id": "doc_003", "edited_fields": None, "reason": None, **extra},
        headers=AUTH_HEADERS,
    )


def service_reviews(monkeypatch, status, body=None):
    """Mazen's /followups-approval answers with this status; returns the bodies it received."""
    received = []

    def fake_post(url, json=None, headers=None, timeout=None):
        received.append({"url": url, "json": json, "key": headers["X-MedAssist-Key"]})
        return httpx.Response(status, json=body or {}, request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)
    return received


def test_approving_a_followup_summary_updates_the_service_then_records_it(monkeypatch):
    received = service_reviews(monkeypatch, 200, {"followup_id": "fu_0007", "approval_status": "approved"})

    res = review()

    assert res.status_code == 200
    assert res.json()["review_status"] == "approved"
    assert received == [{
        "url": f"{SERVICE}/followups-approval",
        "json": {"followup_id": "fu_0007", "reviewer_id": "doc_003", "decision": "approve", "edited_fields": None},
        "key": "dev_local_gateway_key_secret_123",
    }]

    again = review()
    assert again.status_code == 409
    assert again.json()["code"] == "ALREADY_REVIEWED"
    assert len(received) == 1  # a second decision never reaches the service


def test_a_refused_review_leaves_no_record_behind(monkeypatch):
    refused = {"error": "Invalid input", "code": "INVALID_INPUT",
               "details": ["entity_id: this check-in has no summary to review yet"]}
    service_reviews(monkeypatch, 400, refused)

    res = review()
    assert res.status_code == 400
    assert res.json()["code"] == "INVALID_INPUT"
    assert res.json()["details"] == refused["details"]

    # Once the summary exists, the doctor can approve it: the refusal recorded nothing.
    service_reviews(monkeypatch, 200, {"followup_id": "fu_0007", "approval_status": "approved"})
    assert review().status_code == 200


def test_an_unknown_checkin_is_entity_not_found(monkeypatch):
    service_reviews(monkeypatch, 404, {"error": "Follow-up not found", "code": "FOLLOWUP_NOT_FOUND"})
    res = review(entity_id="fu_9999")
    assert res.status_code == 404
    assert res.json()["code"] == "ENTITY_NOT_FOUND"
