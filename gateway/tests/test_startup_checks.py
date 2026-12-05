import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from core.startup_checks import (  # noqa: E402
    PUBLIC_DEFAULT_KEY,
    assert_secure_configuration,
    find_production_problems,
    find_secret_problems,
    is_production,
)

STRONG_KEY = "k" * 48
STRONG_JWT = "j" * 48

VALID_PROD_ENV = {
    "MEDASSIST_ENV": "production",
    "MEDASSIST_INTERNAL_SERVICE_KEY": STRONG_KEY,
    "MEDASSIST_JWT_SECRET": STRONG_JWT,
    "DATABASE_URL": "postgresql://user:pass@db.example.com/medassist?sslmode=require",
    "MEDASSIST_STORAGE_MODE": "supabase",
    "SUPABASE_URL": "https://example.supabase.co",
    "SUPABASE_SERVICE_ROLE_KEY": "sb-service-role-key",
    "CORS_ORIGINS": "https://med-assist-ai-lilac.vercel.app",
    "GATEWAY_BASE_URL": "https://medassist-ai-r6es.onrender.com",
    "MAZEN_SERVICE_URL": "https://medassist-ai-1-mcdl.onrender.com",
}


def test_strong_separate_secrets_have_no_problems():
    assert find_secret_problems({"MEDASSIST_WEBHOOK_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT}) == []
    assert find_secret_problems({"MEDASSIST_INTERNAL_SERVICE_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT}) == []


@pytest.mark.parametrize(
    "env, expected",
    [
        ({}, ["MEDASSIST_WEBHOOK_KEY", "MEDASSIST_JWT_SECRET is not set"]),
        (
            {"MEDASSIST_WEBHOOK_KEY": PUBLIC_DEFAULT_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT},
            ["MEDASSIST_WEBHOOK_KEY is still the public development default"],
        ),
        (
            {"MEDASSIST_INTERNAL_SERVICE_KEY": PUBLIC_DEFAULT_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT},
            ["MEDASSIST_INTERNAL_SERVICE_KEY is still the public development default"],
        ),
        (
            {"MEDASSIST_WEBHOOK_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": PUBLIC_DEFAULT_KEY},
            ["MEDASSIST_JWT_SECRET is still the public development default"],
        ),
        (
            {"MEDASSIST_WEBHOOK_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": STRONG_KEY},
            ["MEDASSIST_JWT_SECRET must differ from MEDASSIST_WEBHOOK_KEY"],
        ),
        (
            {"MEDASSIST_WEBHOOK_KEY": "short", "MEDASSIST_JWT_SECRET": "alsoshort"},
            ["MEDASSIST_WEBHOOK_KEY is shorter than", "MEDASSIST_JWT_SECRET is shorter than"],
        ),
    ],
)
def test_each_unsafe_configuration_is_named(env, expected):
    problems = find_secret_problems(env)
    assert len(problems) == len(expected)
    for fragment in expected:
        assert any(fragment in problem for problem in problems)


def test_problems_never_contain_the_secret_values():
    env = {"MEDASSIST_WEBHOOK_KEY": "short-secret-value", "MEDASSIST_JWT_SECRET": "short-jwt-value"}
    text = " ".join(find_secret_problems(env))
    assert "short-secret-value" not in text and "short-jwt-value" not in text


def test_production_is_detected_from_the_environment():
    assert is_production({"MEDASSIST_ENV": "production"}) is True
    assert is_production({"MEDASSIST_ENV": "PROD"}) is True
    assert is_production({"RENDER": "true"}) is True


def test_production_with_default_secrets_refuses_to_start():
    with pytest.raises(RuntimeError) as error:
        assert_secure_configuration({"MEDASSIST_ENV": "production", "MEDASSIST_WEBHOOK_KEY": PUBLIC_DEFAULT_KEY})
    message = str(error.value)
    assert "Refusing to start" in message and "MEDASSIST_JWT_SECRET" in message
    assert PUBLIC_DEFAULT_KEY not in message


def test_production_guards_block_unsafe_flags_and_wildcard_cors():
    bad_env = {
        **VALID_PROD_ENV,
        "CORS_ORIGINS": "*",
        "MEDASSIST_AI_FORCE_ERROR": "503",
        "MEDASSIST_TTS_FORCE_DOWN": "true",
        "MEDASSIST_STORAGE_MODE": "memory",
        "GATEWAY_BASE_URL": "http://localhost:8000",
        "MAZEN_SERVICE_URL": "http://localhost:8100",
    }
    problems = " ".join(find_production_problems(bad_env))
    assert "CORS_ORIGINS" in problems
    assert "MAZEN_SERVICE_URL" in problems
    assert "MEDASSIST_AI_FORCE_ERROR" in problems
    assert "MEDASSIST_TTS_FORCE_DOWN" in problems
    assert "MEDASSIST_STORAGE_MODE" in problems
    assert "GATEWAY_BASE_URL" in problems


def test_production_with_valid_config_starts():
    assert_secure_configuration(VALID_PROD_ENV)


def test_local_development_with_defaults_is_not_blocked(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    for name in ("MEDASSIST_ENV", "RENDER", "DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)
    assert_secure_configuration({"MEDASSIST_STORAGE_MODE": "memory"})


def test_ensure_database_migrated_skips_memory_and_runs_when_needed(monkeypatch):
    from core import migrate as migrate_mod

    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    assert migrate_mod.ensure_database_migrated() is False

    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "supabase")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost/db")

    calls: list[str] = []
    monkeypatch.setattr(migrate_mod, "_needs_upgrade", lambda head: True)
    import alembic.command

    monkeypatch.setattr(alembic.command, "upgrade", lambda cfg, rev: calls.append(rev))
    assert migrate_mod.ensure_database_migrated() is True
    assert calls == ["head"]

    calls.clear()
    monkeypatch.setattr(migrate_mod, "_needs_upgrade", lambda head: False)
    assert migrate_mod.ensure_database_migrated() is True
    assert calls == []
