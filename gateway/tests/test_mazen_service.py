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
from core.auth_utils import create_access_token  # noqa: E402

PATIENT_HEADERS = {
    "Authorization": f"Bearer {create_access_token({'sub': 'usr_pat_001', 'role': 'patient', 'patient_id': 'pat_001'})}"
}
DOCTOR_HEADERS = {
    "Authorization": f"Bearer {create_access_token({'sub': 'usr_doc_003', 'role': 'doctor', 'doctor_id': 'doc_003'})}"
}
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
        headers=PATIENT_HEADERS,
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
        "/api/appointments", json={"patient_id": "pat_001", "slot_id": "slot_x", "reason_text": None}, headers=PATIENT_HEADERS
    )

    assert res.status_code == 409
    assert res.json() == taken
    assert str(calls[0].url) == f"{SERVICE}/appointments-create"


def test_a_service_that_cannot_be_reached_is_503(monkeypatch):
    def down(request):
        raise httpx.ConnectError("connection refused", request=request)

    service_answers(monkeypatch, down)
    res = client.get("/api/reminders", params={"patient_id": "pat_001"}, headers=PATIENT_HEADERS)
    assert res.status_code == 503
    assert res.json()["code"] == "AI_UNAVAILABLE"


def test_without_the_service_url_returns_service_unavailable(monkeypatch):
    monkeypatch.delenv("MAZEN_SERVICE_URL", raising=False)
    res = client.get("/api/appointments", params={"patient_id": "pat_001"}, headers=PATIENT_HEADERS)

    assert res.status_code == 503
    assert res.json()["code"] == "SERVICE_UNAVAILABLE"


# ---------- S4 for follow-up summaries ----------


def review(decision="approve", entity_id="fu_0007", **extra):
    return client.post(
        "/api/approvals",
        json={"entity_type": "followup_summary", "entity_id": entity_id, "decision": decision,
              "reviewer_id": "doc_003", "edited_fields": None, "reason": None, **extra},
        headers=DOCTOR_HEADERS,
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


def test_a_rejection_does_not_lock_the_summary(monkeypatch):
    """M13 has no "rejected": the summary stays a draft in the service, so the doctor can still approve it later."""
    received = service_reviews(monkeypatch, 200, {"followup_id": "fu_0007", "approval_status": "draft"})
    rejected = review("reject", reason="Misses the night pain")
    assert rejected.status_code == 200
    assert rejected.json()["review_status"] == "rejected"

    approved = review()
    assert approved.status_code == 200
    assert approved.json()["review_status"] == "approved"
    assert [body["json"]["decision"] for body in received] == ["reject", "approve"]
    assert review().status_code == 409  # approved once: that is final


def test_a_service_that_cannot_be_reached_records_nothing(monkeypatch):
    def down(url, json=None, headers=None, timeout=None):
        raise httpx.ConnectError("connection refused", request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", down)
    res = review()
    assert res.status_code == 503

    service_reviews(monkeypatch, 200, {"followup_id": "fu_0007", "approval_status": "approved"})
    assert review().status_code == 200  # nothing was left behind by the failed attempt


# ---------- Whose data a signed-in user may touch ----------


def signed_in(role, patient_id=None, doctor_id=None):
    token = create_access_token({
        "sub": f"usr_{role}", "email": f"{role}@example.local", "role": role, "full_name": "Test User",
        "patient_id": patient_id, "doctor_id": doctor_id,
    })
    return {"Authorization": f"Bearer {token}"}


def test_a_patient_may_only_use_their_own_patient_id(monkeypatch):
    calls = service_answers(monkeypatch, lambda request: httpx.Response(200, json={"items": [], "total": 0}))
    patient = signed_in("patient", patient_id="pat_007")

    assert client.get("/api/reminders", params={"patient_id": "pat_007"}, headers=patient).status_code == 200
    other = client.get("/api/reminders", params={"patient_id": "pat_001"}, headers=patient)
    assert other.status_code == 403
    assert other.json()["code"] == "FORBIDDEN"
    booking = client.post("/api/appointments", json={"patient_id": "pat_001", "slot_id": "s", "reason_text": None},
                          headers=patient)
    assert booking.status_code == 403
    assert client.put("/api/patients/pat_001/preferences", json={"format": "text", "times": ["09:00"],
                      "language": "en"}, headers=patient).status_code == 403
    assert client.get("/api/doctor/followups", params={"doctor_id": "doc_003"}, headers=patient).status_code == 403
    assert len(calls) == 1  # only the allowed call reached the service


def test_a_doctor_may_only_list_their_own_checkins(monkeypatch):
    calls = service_answers(monkeypatch, lambda request: httpx.Response(200, json={"items": [], "total": 0}))
    doctor = signed_in("doctor", doctor_id="doc_003")

    assert client.get("/api/doctor/followups", params={"doctor_id": "doc_003"}, headers=doctor).status_code == 200
    assert client.get("/api/doctor/followups", params={"doctor_id": "doc_004"}, headers=doctor).status_code == 403
    assert client.get("/api/reminders", params={"patient_id": "pat_001"}, headers=doctor).status_code == 403
    assert len(calls) == 1


def test_the_admin_and_internal_service_calls_may_use_any(monkeypatch):
    calls = service_answers(monkeypatch, lambda request: httpx.Response(200, json={"items": [], "total": 0}))
    admin = signed_in("admin")

    assert client.get("/api/appointments", params={"patient_id": "pat_001"}, headers=admin).status_code == 200
    assert client.get("/api/doctor/followups", params={"doctor_id": "doc_004"}, headers=admin).status_code == 200
    # Bare X-MedAssist-Key without user login must be rejected with 401
    assert client.get(
        "/api/reminders",
        params={"patient_id": "pat_001"},
        headers={"X-MedAssist-Key": "dev_local_gateway_key_secret_123"},
    ).status_code == 401
    assert len(calls) == 2
