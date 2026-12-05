"""Phase 8 verification: Password + TOTP protected /internal console & sandbox schema isolation."""
from __future__ import annotations

import os
import sys

import pyotp
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"
os.environ["MEDASSIST_JWT_SECRET"] = "test_jwt_secret_at_least_48_characters_long_123456"

from core.auth_utils import CONSOLE_COOKIE, create_access_token, hash_password  # noqa: E402
from core.ratelimit import limiter  # noqa: E402
from database import get_active_schema  # noqa: E402
from main import app  # noqa: E402
from repositories.store import StoreRepository, reset_memory_store  # noqa: E402


def _auth_header(role: str, sub: str, **extra) -> dict[str, str]:
    claims = {"sub": sub, "role": role, "email": f"{sub}@clinic.local", "full_name": sub, **extra}
    return {"Authorization": f"Bearer {create_access_token(claims)}"}


ADMIN_HEADERS = _auth_header("admin", "usr_adm_001")
DOCTOR_HEADERS = _auth_header("doctor", "usr_doc_003", doctor_id="doc_003")
PATIENT_HEADERS = _auth_header("patient", "usr_pat_001", patient_id="pat_001")


@pytest.fixture(autouse=True)
def reset_state(monkeypatch):
    reset_memory_store()
    monkeypatch.delenv("INTERNAL_CONSOLE_PASSWORD_HASH", raising=False)
    monkeypatch.delenv("INTERNAL_CONSOLE_TOTP_SECRET", raising=False)
    yield


def test_internal_routes_hidden_from_openapi():
    client = TestClient(app)
    spec = client.get("/openapi.json").json()
    internal_paths = [p for p in spec.get("paths", {}) if p.startswith("/api/internal")]
    assert internal_paths == []


def test_internal_console_authz_and_lock_state():
    client = TestClient(app)

    # Anonymous & non-admin blocked
    assert client.get("/api/internal/session").status_code == 401
    assert client.get("/api/internal/session", headers={"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}).status_code == 401
    assert client.get("/api/internal/session", headers=PATIENT_HEADERS).status_code == 403
    assert client.get("/api/internal/session", headers=DOCTOR_HEADERS).status_code == 403
    assert client.get("/api/internal/health", headers=DOCTOR_HEADERS).status_code == 403

    # Admin before unlock gets unlocked=False on /session and 403 CONSOLE_LOCKED on protected endpoints
    sess = client.get("/api/internal/session", headers=ADMIN_HEADERS)
    assert sess.status_code == 200
    assert sess.json()["unlocked"] is False

    health_locked = client.get("/api/internal/health", headers=ADMIN_HEADERS)
    assert health_locked.status_code == 403
    assert health_locked.json()["code"] == "CONSOLE_LOCKED"


def test_unlock_password_totp_secret_masking_and_lock(monkeypatch):
    totp_secret = pyotp.random_base32()
    pw_hash = hash_password("SuperConsolePass!99")
    monkeypatch.setenv("INTERNAL_CONSOLE_PASSWORD_HASH", pw_hash)
    monkeypatch.setenv("INTERNAL_CONSOLE_TOTP_SECRET", totp_secret)
    monkeypatch.setenv("LLM_API_KEY", "gsk_very_secret_test_key_9876")

    client = TestClient(app)

    # Wrong password rejected & audited
    bad_pw = client.post(
        "/api/internal/unlock",
        headers=ADMIN_HEADERS,
        json={"password": "WrongPassword", "totp": pyotp.TOTP(totp_secret).now()},
    )
    assert bad_pw.status_code == 401

    # Wrong TOTP rejected & audited
    bad_totp = client.post(
        "/api/internal/unlock",
        headers=ADMIN_HEADERS,
        json={"password": "SuperConsolePass!99", "totp": "000000"},
    )
    assert bad_totp.status_code == 401

    # Valid password + TOTP unlocks & sets ma_console cookie
    ok = client.post(
        "/api/internal/unlock",
        headers=ADMIN_HEADERS,
        json={"password": "SuperConsolePass!99", "totp": pyotp.TOTP(totp_secret).now()},
    )
    assert ok.status_code == 200
    assert ok.json()["unlocked"] is True
    assert CONSOLE_COOKIE in client.cookies

    # Config redacts all secrets
    cfg = client.get("/api/internal/config", headers=ADMIN_HEADERS)
    assert cfg.status_code == 200
    body_text = cfg.text
    assert "SuperConsolePass!99" not in body_text
    assert totp_secret not in body_text
    assert "gsk_very_secret_test_key_9876" not in body_text
    assert "test_jwt_secret_at_least_48_characters_long_123456" not in body_text
    assert cfg.json()["config"]["llm_api_key"] == "****9876"

    # Health works once unlocked
    h = client.get("/api/internal/health", headers=ADMIN_HEADERS)
    assert h.status_code == 200
    assert h.json()["database"]["ok"] is True

    # Lock clears cookie and re-locks endpoints
    lk = client.post("/api/internal/lock", headers=ADMIN_HEADERS)
    assert lk.status_code == 200
    assert lk.json()["unlocked"] is False
    assert client.get("/api/internal/health", headers=ADMIN_HEADERS).status_code == 403

    actions = [ev["action"] for ev in StoreRepository.list_audit_logs(limit=20)]
    assert "console.unlock_failed" in actions
    assert "console.unlocked" in actions
    assert "console.locked" in actions


def test_unlock_rate_limit_enforced(monkeypatch):
    if not limiter.enabled:
        pytest.skip("Rate limiter disabled in test env")
    monkeypatch.setenv("INTERNAL_CONSOLE_PASSWORD_HASH", hash_password("ExactPass!2026"))
    client = TestClient(app)

    for _ in range(5):
        res = client.post("/api/internal/unlock", headers=ADMIN_HEADERS, json={"password": "nope"})
        assert res.status_code == 401

    blocked = client.post("/api/internal/unlock", headers=ADMIN_HEADERS, json={"password": "nope"})
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"


def test_sandbox_header_ignored_unless_unlocked_console_or_sandbox_jwt(monkeypatch):
    seen_schemas: list[str] = []

    @app.get("/api/_test_schema_probe")
    def _probe():
        seen_schemas.append(get_active_schema())
        return {"schema": get_active_schema()}

    try:
        client = TestClient(app)

        # Even if a regular doctor or patient sends X-MedAssist-Sandbox: 1, middleware MUST ignore it
        r1 = client.get("/api/_test_schema_probe", headers={**DOCTOR_HEADERS, "X-MedAssist-Sandbox": "1"})
        assert r1.status_code == 200
        assert r1.json()["schema"] == "public"

        # Public endpoint with forged sandbox header is ignored without ma_console cookie
        r2 = client.get("/health", headers={"X-MedAssist-Sandbox": "1"})
        assert r2.status_code == 200
        assert get_active_schema() == "public"

        # Unlock console as admin (local env without CONSOLE_PASSWORD_HASH configured allows admin unlock)
        unlock = client.post("/api/internal/unlock", headers=ADMIN_HEADERS, json={"password": ""})
        assert unlock.status_code == 200

        # Now X-MedAssist-Sandbox: 1 activates sandbox schema for that request and resets afterward
        r3 = client.get("/api/_test_schema_probe", headers={**ADMIN_HEADERS, "X-MedAssist-Sandbox": "1"})
        assert r3.status_code == 200
        assert r3.json()["schema"] == "sandbox"
        assert get_active_schema() == "public"

        # Persona endpoint issues a sandbox-scoped JWT whose requests run in sandbox schema automatically
        p_res = client.post("/api/internal/sandbox/persona", headers=ADMIN_HEADERS, json={"role": "patient"})
        assert p_res.status_code == 200
        persona_token = p_res.json()["access_token"]
        r4 = client.get("/api/_test_schema_probe", headers={"Authorization": f"Bearer {persona_token}"})
        assert r4.status_code == 200
        assert r4.json()["schema"] == "sandbox"
        assert get_active_schema() == "public"
    finally:
        app.router.routes[:] = [r for r in app.router.routes if getattr(r, "path", None) != "/api/_test_schema_probe"]


def test_flags_sandbox_ops_jobs_and_audit_csv():
    client = TestClient(app)
    assert client.post("/api/internal/unlock", headers=ADMIN_HEADERS, json={"password": ""}).status_code == 200

    # Flags toggle + runtime enforcement
    put_flags = client.put(
        "/api/internal/flags",
        headers=ADMIN_HEADERS,
        json={"tts_enabled": False, "uploads_enabled": False, "maintenance_banner": "Scheduled test"},
    )
    assert put_flags.status_code == 200
    assert put_flags.json()["flags"]["tts_enabled"] is False
    assert put_flags.json()["flags"]["uploads_enabled"] is False
    assert put_flags.json()["flags"]["maintenance_banner"] == "Scheduled test"

    tts_blocked = client.post("/api/tts", headers=ADMIN_HEADERS, json={"text": "hello", "language": "en"})
    assert tts_blocked.status_code == 503
    assert tts_blocked.json()["code"] == "SERVICE_DISABLED"

    up_blocked = client.post(
        "/api/uploads/init",
        headers=ADMIN_HEADERS,
        json={"patient_id": "pat_001", "file_name": "lab.pdf", "content_type": "application/pdf", "file_size_bytes": 100},
    )
    assert up_blocked.status_code == 503
    assert up_blocked.json()["code"] == "SERVICE_DISABLED"

    # Sandbox triggers
    assert client.post("/api/internal/sandbox/reset", headers=ADMIN_HEADERS).status_code == 200
    assert client.post("/api/internal/sandbox/end-visit", headers=ADMIN_HEADERS, json={}).status_code == 200
    assert client.post("/api/internal/sandbox/fire-reminder", headers=ADMIN_HEADERS, json={}).status_code == 200
    assert (
        client.post(
            "/api/internal/sandbox/generate-briefing",
            headers=ADMIN_HEADERS,
            json={"doctor_id": "doc_003", "language": "ar"},
        ).status_code
        == 200
    )

    # Jobs + sweep
    jobs_res = client.get("/api/internal/jobs", headers=ADMIN_HEADERS)
    assert jobs_res.status_code == 200
    assert "medical_documents" in jobs_res.json()

    sweep_res = client.post("/api/internal/jobs/sweep", headers=ADMIN_HEADERS, json={"max_age_minutes": 15})
    assert sweep_res.status_code == 200

    # AI runs & Audit JSON + CSV (with formula escaping)
    StoreRepository.write_audit(actor="=evil_formula", action="llm_call", workflow_id="wf_test", model="test-llm")
    ai_res = client.get("/api/internal/ai-runs", headers=ADMIN_HEADERS)
    assert ai_res.status_code == 200
    assert any(r.get("model") == "test-llm" for r in ai_res.json()["runs"])

    csv_res = client.get("/api/internal/audit?format=csv", headers=ADMIN_HEADERS)
    assert csv_res.status_code == 200
    assert csv_res.headers["content-type"].startswith("text/csv")
    assert "'=evil_formula" in csv_res.text
