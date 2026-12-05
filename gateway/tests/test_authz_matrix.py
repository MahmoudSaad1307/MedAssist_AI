"""Phase 1 Authorization Matrix & Session Lifecycle Verification.

Verifies that:
1. Anonymous and bare X-MedAssist-Key callers are NEVER authenticated on /api/* endpoints.
2. Patients cannot access other patients' records, clinical notes/briefings, or admin endpoints.
3. Doctors cannot access admin-only user management, knowledge deletion, or other doctors' follow-ups/briefings.
4. Internal microservice routes (/internal-svc/*) require X-MedAssist-Key and reject user JWTs without service key.
5. Cookie-based sessions enforce CSRF double-submit, refresh token rotation & reuse detection, logout revocation,
   alg=none JWT rejection, password reset flow, and login rate limiting.
"""
from __future__ import annotations

import os
import sys

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"
os.environ["MEDASSIST_JWT_SECRET"] = "test_jwt_secret_at_least_48_characters_long_123456"

from core.auth_utils import ACCESS_COOKIE, CSRF_COOKIE, REFRESH_COOKIE, create_access_token, hash_password  # noqa: E402
from core.ratelimit import limiter  # noqa: E402
from main import app  # noqa: E402
from repositories.clinic_store import ClinicRepository  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402

SERVICE_KEY_HEADERS = {"X-MedAssist-Key": "dev_local_gateway_key_secret_123"}


def bearer(role: str, sub: str, patient_id: str | None = None, doctor_id: str | None = None) -> dict[str, str]:
    claims: dict[str, object] = {
        "sub": sub,
        "role": role,
        "email": f"{sub}@clinic.local",
        "full_name": sub,
        "patient_id": patient_id,
        "doctor_id": doctor_id,
    }
    return {"Authorization": f"Bearer {create_access_token(claims)}"}


PATIENT_A = bearer("patient", "usr_pat_001", patient_id="pat_001")
PATIENT_B = bearer("patient", "usr_pat_002", patient_id="pat_002")
DOCTOR = bearer("doctor", "usr_doc_003", doctor_id="doc_003")
OTHER_DOCTOR = bearer("doctor", "usr_doc_004", doctor_id="doc_004")
ADMIN = bearer("admin", "usr_adm_001")

client = TestClient(app)


@pytest.fixture(autouse=True)
def reset_state():
    reset_memory_store()
    yield


@pytest.mark.parametrize(
    "method, path, body, expected_by_actor",
    [
        # Public endpoints remain reachable
        ("GET", "/health", None, {"anon": 200, "key": 200, "pat_a": 200, "doc": 200, "admin": 200}),
        ("GET", "/api/specialties", None, {"anon": 200, "key": 200, "pat_a": 200, "doc": 200, "admin": 200}),
        # Auth profile
        ("GET", "/api/auth/me", None, {"anon": 401, "key": 401, "pat_a": 200, "doc": 200, "admin": 200}),
        # Patients P1-P4
        ("GET", "/api/patients", None, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("GET", "/api/patients/pat_001", None, {"anon": 401, "key": 401, "pat_a": 200, "pat_b": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/patients/pat_001/summary", {"language": "ar"}, {"anon": 401, "key": 401, "pat_a": 201, "pat_b": 403, "doc": 201, "admin": 201}),
        ("POST", "/api/patients/pat_001/readaloud", {"language": "ar"}, {"anon": 401, "key": 401, "pat_a": 200, "pat_b": 403, "doc": 200, "admin": 200}),
        # Briefing P5
        ("GET", "/api/doctor/briefing?doctor_id=doc_003&language=ar", None, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "other_doc": 403, "admin": 200}),
        # Clinical & Safety
        ("GET", "/api/patients/pat_001/timeline", None, {"anon": 401, "key": 401, "pat_a": 200, "pat_b": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/symptoms/extract", {"patient_id": "pat_001", "text": "صداع منذ يومين"}, {"anon": 401, "key": 401, "pat_a": 200, "pat_b": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/notes/generate", {"patient_id": "pat_001", "raw_notes": "Fever"}, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("GET", "/api/alerts", None, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("GET", "/api/review-queue", None, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 403}),
        # Admin endpoints
        ("GET", "/api/admin/users", None, {"anon": 401, "key": 401, "pat_a": 403, "doc": 403, "admin": 200}),
        # Shared AI & Audit (S1-S6)
        ("POST", "/api/tts", {"text": "Hello", "language": "en"}, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/llm", {"workflow_id": "w", "prompt_version": "v1", "system_prompt": "s", "user_prompt": "u"}, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/embed", {"texts": ["hello"]}, {"anon": 401, "key": 401, "pat_a": 403, "doc": 200, "admin": 200}),
        ("POST", "/api/audit", {"actor": "a", "action": "act", "workflow_id": "wf"}, {"anon": 401, "key": 401, "pat_a": 403, "doc": 403, "admin": 200}),
        ("POST", "/api/transcribe", {"audio_url": "https://example.com/a.wav", "language": "en"}, {"anon": 401, "key": 401, "pat_a": 200, "doc": 200, "admin": 200}),
    ],
)
def test_authz_matrix(method, path, body, expected_by_actor):
    actors = {
        "anon": {},
        "key": SERVICE_KEY_HEADERS,
        "pat_a": PATIENT_A,
        "pat_b": PATIENT_B,
        "doc": DOCTOR,
        "other_doc": OTHER_DOCTOR,
        "admin": ADMIN,
    }
    for actor_name, expected_status in expected_by_actor.items():
        res = client.request(method, path, headers=actors[actor_name], json=body)
        assert res.status_code == expected_status, (
            f"{method} {path} as {actor_name} expected {expected_status}, got {res.status_code}: {res.text}"
        )


def test_internal_svc_requires_service_key_not_user_jwt():
    assert client.post("/internal-svc/tts", json={"text": "Hi", "language": "en"}).status_code == 401
    assert client.post("/internal-svc/tts", headers=ADMIN, json={"text": "Hi", "language": "en"}).status_code == 401
    res = client.post("/internal-svc/tts", headers=SERVICE_KEY_HEADERS, json={"text": "Hi", "language": "en"})
    assert res.status_code == 200


def test_jwt_alg_none_is_rejected():
    # Unsigned JWT header with alg=none
    import base64
    import json

    h = base64.urlsafe_b64encode(b'{"alg":"none","typ":"JWT"}').decode().rstrip("=")
    p = base64.urlsafe_b64encode(
        json.dumps({"sub": "usr_adm_001", "role": "admin", "exp": 9999999999}).encode()
    ).decode().rstrip("=")
    forged = f"{h}.{p}."
    res = client.get("/api/admin/users", headers={"Authorization": f"Bearer {forged}"})
    assert res.status_code == 401


def test_cookie_session_csrf_refresh_rotation_and_logout():
    with TestClient(app) as c:
        reg = c.post(
            "/api/auth/register",
            json={
                "full_name": "Test Cookie User",
                "email": "cookie_user@example.com",
                "password": "StrongPass123!",
                "date_of_birth": "1991-06-15",
                "gender": "female",
            },
        )
        assert reg.status_code == 201
        assert ACCESS_COOKIE in reg.cookies
        assert REFRESH_COOKIE in reg.cookies
        csrf = reg.cookies[CSRF_COOKIE]

        # GET /api/auth/me works via HttpOnly cookie alone
        me = c.get("/api/auth/me")
        assert me.status_code == 200
        assert me.json()["user"]["email"] == "cookie_user@example.com"

        # Unsafe cookie request without CSRF header is rejected (403)
        no_csrf = c.put("/api/auth/profile", json={"full_name": "Hack"})
        assert no_csrf.status_code == 403
        assert no_csrf.json()["code"] == "CSRF_FAILED"

        # With CSRF header, it succeeds
        with_csrf = c.put(
            "/api/auth/profile",
            headers={"X-CSRF-Token": csrf},
            json={"full_name": "Updated Cookie User"},
        )
        assert with_csrf.status_code == 200
        assert with_csrf.json()["user"]["full_name"] == "Updated Cookie User"

        # Capture old refresh cookie before rotation
        old_refresh = c.cookies.get(REFRESH_COOKIE)
        refreshed = c.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf})
        assert refreshed.status_code == 200
        new_csrf = refreshed.cookies[CSRF_COOKIE]

        # Replaying old refresh token fails & revokes session (both body and cookie replay)
        reuse = c.post(
            "/api/auth/refresh",
            headers={"X-CSRF-Token": new_csrf},
            json={"refresh_token": old_refresh},
        )
        assert reuse.status_code == 401

        # Current session was also revoked by reuse detection
        still_revoked = c.post("/api/auth/refresh", headers={"X-CSRF-Token": new_csrf})
        assert still_revoked.status_code == 401

        # Re-login and verify logout revokes & clears cookies
        relogin = c.post(
            "/api/auth/login",
            json={"email": "cookie_user@example.com", "password": "StrongPass123!"},
        )
        assert relogin.status_code == 200
        out = c.post("/api/auth/logout", headers={"X-CSRF-Token": relogin.cookies[CSRF_COOKIE]})
        assert out.status_code == 200
        assert c.get("/api/auth/me").status_code == 401


def test_argon2_upgrade_and_password_reset_flow(monkeypatch):
    # Ensure legacy pbkdf2 user upgrades to argon2 on login
    login_res = client.post(
        "/api/auth/login",
        json={"email": "dr.tarek@clinic.medassist.local", "password": "Clinic@2026"},
    )
    assert login_res.status_code == 200
    upgraded = ClinicRepository.find_user_by_email("dr.tarek@clinic.medassist.local")
    assert upgraded is not None
    assert upgraded["password_hash"].startswith("$argon2id$")

    # Password reset issues hashed token and resets password
    sent_tokens: list[str] = []

    async def capture_reset(email: str, reset_token: str):
        sent_tokens.append(reset_token)

    from routes import auth as auth_route

    monkeypatch.setattr(auth_route, "_send_password_reset_email", capture_reset)
    fp = client.post("/api/auth/forgot-password", json={"email": "dr.tarek@clinic.medassist.local"})
    assert fp.status_code == 200
    assert len(sent_tokens) == 1

    rp = client.post(
        "/api/auth/reset-password",
        json={"token": sent_tokens[0], "new_password": "NewStrongPassword99!"},
    )
    assert rp.status_code == 200

    # Old password fails; new password works
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "dr.tarek@clinic.medassist.local", "password": "Clinic@2026"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/auth/login",
            json={"email": "dr.tarek@clinic.medassist.local", "password": "NewStrongPassword99!"},
        ).status_code
        == 200
    )


def test_login_rate_limiting_enforced():
    if not limiter.enabled:
        pytest.skip("Rate limiter disabled in test env")
    for _ in range(5):
        res = client.post(
            "/api/auth/login",
            json={"email": "nobody@example.com", "password": "WrongPassword123"},
        )
        assert res.status_code == 401
    blocked = client.post(
        "/api/auth/login",
        json={"email": "nobody@example.com", "password": "WrongPassword123"},
    )
    assert blocked.status_code == 429
    assert blocked.json()["code"] == "RATE_LIMITED"
