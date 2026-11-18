"""Contract Part 6.3 checks that apply to every endpoint."""
from __future__ import annotations

import pytest

from app.api.registry import ENDPOINTS, SERVICES

# endpoints where an empty body is valid (everything optional)
EMPTY_BODY_OK = {"knowledge-documents-list": True, "education-pending-list": True}


def _assert_error_shape(resp, status, code=None):
    assert resp.status_code == status, resp.text
    body = resp.json()
    assert isinstance(body, dict)
    assert set(body) <= {"error", "code", "details"}
    assert isinstance(body["error"], str) and isinstance(body["code"], str)
    if code:
        assert body["code"] == code


def test_health_needs_no_key(anon_client):
    r = anon_client.get("/health")
    assert r.status_code == 200
    assert r.json()["database"] == "ok"
    assert r.json()["pgvector"] is True


@pytest.mark.parametrize("ep", ENDPOINTS, ids=lambda e: e.webhook_path)
def test_missing_key_gives_401(anon_client, ep):
    _assert_error_shape(anon_client.post(f"/webhook/{ep.webhook_path}", json={}), 401, "UNAUTHORIZED")


def test_wrong_key_gives_401(anon_client):
    r = anon_client.post("/webhook/knowledge-documents-get", json={"document_id": "kdoc_0001"},
                         headers={"X-MedAssist-Key": "wrong"})
    _assert_error_shape(r, 401, "UNAUTHORIZED")


@pytest.mark.parametrize("ep", [e for e in ENDPOINTS if not EMPTY_BODY_OK.get(e.webhook_path)],
                         ids=lambda e: e.webhook_path)
def test_empty_body_gives_400(client, ep):
    _assert_error_shape(client.post(f"/webhook/{ep.webhook_path}", json={}), 400, "INVALID_INPUT")


@pytest.mark.parametrize("ep", [s for s in SERVICES], ids=lambda e: e.webhook_path)
def test_services_empty_body_gives_400(client, ep):
    _assert_error_shape(client.post(f"/api/{ep.webhook_path}", json={}), 400, "INVALID_INPUT")


def test_non_json_body_gives_400(client):
    r = client.post("/webhook/knowledge-documents-get", content=b"not json", headers={"Content-Type": "application/json"})
    _assert_error_shape(r, 400, "INVALID_INPUT")


def test_numeric_id_rejected(client):
    _assert_error_shape(client.post("/webhook/knowledge-documents-get", json={"document_id": 1}), 400, "INVALID_INPUT")


def test_unknown_route_uses_error_shape(client):
    _assert_error_shape(client.get("/api/does-not-exist"), 404)
