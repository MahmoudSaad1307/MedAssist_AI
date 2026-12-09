"""Phase 5 tests: Mazen internal alert endpoint, production guardrails, and sandbox forwarding."""
from __future__ import annotations

import os
import sys

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from clients import mazen_client  # noqa: E402
from database import set_active_schema  # noqa: E402
from main import app  # noqa: E402
from repositories.clinic_store import ClinicRepository  # noqa: E402

client = TestClient(app)


def test_internal_alerts_requires_service_key():
    resp = client.post(
        "/internal-svc/alerts",
        json={"patient_id": "pat_001", "doctor_id": "doc_003", "followup_id": "fu_0001"},
    )
    assert resp.status_code == 401


def test_internal_alerts_creates_urgent_alert(monkeypatch):
    from core.security import get_expected_webhook_key

    captured = {}

    def fake_add_alert(alert):
        captured["alert"] = alert
        return {"alert_id": "alt_test1", "status": "open", "created_at": "2026-12-05T10:00:00+02:00", **alert}

    monkeypatch.setattr(ClinicRepository, "add_alert", staticmethod(fake_add_alert))

    resp = client.post(
        "/internal-svc/alerts",
        headers={"X-MedAssist-Key": get_expected_webhook_key()},
        json={
            "patient_id": "pat_001",
            "doctor_id": "doc_003",
            "followup_id": "fu_0001",
            "reason_en": "Patient reports chest pain",
        },
    )
    assert resp.status_code == 200
    body = resp.json()
    assert body["priority"] == "urgent"
    assert body["source"] == "followup_checkin"
    assert captured["alert"]["doctor_id"] == "doc_003"
    assert "chest pain" in captured["alert"]["reason_en"]


def test_mazen_client_headers_include_sandbox_when_active():
    try:
        set_active_schema("sandbox")
        assert mazen_client._headers()["X-MedAssist-Sandbox"] == "1"
        set_active_schema("public")
        assert "X-MedAssist-Sandbox" not in mazen_client._headers()
    finally:
        set_active_schema("public")


def test_forward_to_mazen_refuses_n8n_fallback_in_production(monkeypatch):
    monkeypatch.delenv("MAZEN_SERVICE_URL", raising=False)
    monkeypatch.setenv("MEDASSIST_ENV", "production")
    import asyncio

    resp = asyncio.run(mazen_client.forward_to_mazen("appointments-list", {"patient_id": "pat_001"}))
    assert resp.status_code == 503
