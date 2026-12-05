import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from core.startup_checks import (  # noqa: E402
    PUBLIC_DEFAULT_KEY,
    assert_secure_configuration,
    find_secret_problems,
    is_production,
)

STRONG_KEY = "k" * 40
STRONG_JWT = "j" * 48


def test_strong_separate_secrets_have_no_problems():
    assert find_secret_problems({"MEDASSIST_WEBHOOK_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT}) == []


@pytest.mark.parametrize(
    "env, expected",
    [
        ({}, ["MEDASSIST_WEBHOOK_KEY is not set", "MEDASSIST_JWT_SECRET is not set"]),
        (
            {"MEDASSIST_WEBHOOK_KEY": PUBLIC_DEFAULT_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT},
            ["MEDASSIST_WEBHOOK_KEY is still the public development default"],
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


def test_production_with_strong_secrets_starts():
    assert_secure_configuration(
        {"MEDASSIST_ENV": "production", "MEDASSIST_WEBHOOK_KEY": STRONG_KEY, "MEDASSIST_JWT_SECRET": STRONG_JWT}
    )


def test_local_development_with_defaults_is_not_blocked(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    for name in ("MEDASSIST_ENV", "RENDER"):
        monkeypatch.delenv(name, raising=False)
    assert_secure_configuration({"MEDASSIST_STORAGE_MODE": "memory"})
