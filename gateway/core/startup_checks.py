"""Refuse to start a production gateway with insecure secrets or dev/test toggles.

Nothing in this module ever logs or raises a secret value.
"""
from __future__ import annotations

import os
from typing import List, Mapping

from core.settings import (
    MIN_JWT_SECRET_LENGTH,
    MIN_WEBHOOK_KEY_LENGTH,
    PUBLIC_DEFAULT_KEY,
    load_settings,
)


def is_production(env: Mapping[str, str] = os.environ) -> bool:
    """Production = explicit MEDASSIST_ENV, a Render deployment, or Postgres persistence."""
    settings = load_settings(env)
    if settings.is_production:
        return True
    if settings.database_url and settings.storage_mode != "memory":
        return True
    return False


def find_secret_problems(env: Mapping[str, str] = os.environ) -> List[str]:
    """Return descriptions of unsafe secret settings without revealing secret values."""
    problems: List[str] = []
    settings = load_settings(env)

    internal_key = settings.internal_service_key.get_secret_value()
    webhook_key = settings.webhook_key.get_secret_value()
    key = internal_key or webhook_key
    key_name = "MEDASSIST_INTERNAL_SERVICE_KEY" if internal_key else "MEDASSIST_WEBHOOK_KEY"
    jwt = settings.jwt_secret.get_secret_value()

    if not key:
        problems.append("MEDASSIST_WEBHOOK_KEY / MEDASSIST_INTERNAL_SERVICE_KEY is not set")
    elif key == PUBLIC_DEFAULT_KEY or key.startswith("dev_local"):
        problems.append(f"{key_name} is still the public development default")
    elif len(key) < MIN_WEBHOOK_KEY_LENGTH:
        problems.append(f"{key_name} is shorter than {MIN_WEBHOOK_KEY_LENGTH} characters")

    if not jwt:
        problems.append("MEDASSIST_JWT_SECRET is not set (it must be a separate secret from service keys)")
    elif jwt == PUBLIC_DEFAULT_KEY or jwt.startswith("dev_local"):
        problems.append("MEDASSIST_JWT_SECRET is still the public development default")
    elif key and jwt == key:
        problems.append(f"MEDASSIST_JWT_SECRET must differ from {key_name}")
    elif len(jwt) < MIN_JWT_SECRET_LENGTH:
        problems.append(f"MEDASSIST_JWT_SECRET is shorter than {MIN_JWT_SECRET_LENGTH} characters")

    return problems


def find_production_problems(env: Mapping[str, str] = os.environ) -> List[str]:
    """Validate non-secret production guardrails (DB, CORS, storage, test flags)."""
    problems: List[str] = []
    settings = load_settings(env)

    if settings.env != "production":
        return problems

    if not settings.database_url:
        problems.append("DATABASE_URL must be configured in production")

    if settings.storage_mode != "supabase":
        problems.append("MEDASSIST_STORAGE_MODE must be 'supabase' in production")
    else:
        if not settings.supabase_url or not settings.supabase_service_role_key.get_secret_value():
            problems.append("SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required in production")

    if not settings.cors_origins or any(origin == "*" for origin in settings.cors_origins):
        problems.append("CORS_ORIGINS must be an explicit allowlist without '*' in production")

    if settings.ai_force_error:
        problems.append("MEDASSIST_AI_FORCE_ERROR must not be set in production")

    if settings.tts_force_down:
        problems.append("MEDASSIST_TTS_FORCE_DOWN must not be true in production")

    if not settings.gateway_base_url or "localhost" in settings.gateway_base_url or "127.0.0.1" in settings.gateway_base_url:
        problems.append("GATEWAY_BASE_URL must be set to a non-localhost URL in production")

    if not settings.mazen_service_url or "localhost" in settings.mazen_service_url or "127.0.0.1" in settings.mazen_service_url:
        problems.append("MAZEN_SERVICE_URL must be set to a non-localhost URL in production")

    return problems


def assert_secure_configuration(env: Mapping[str, str] = os.environ) -> None:
    """Fail fast at gateway startup if production config is unsafe. Local dev/tests pass."""
    if not is_production(env):
        return
    problems = find_secret_problems(env) + find_production_problems(env)
    if problems:
        raise RuntimeError(
            "Refusing to start: insecure production configuration. "
            + "; ".join(problems)
            + ". Set strong random values (for example `python -c \"import secrets; print(secrets.token_urlsafe(48))\"`)."
        )
