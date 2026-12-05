"""Refuse to start a production gateway that still uses the public development secrets.

The default webhook key is written in the repository and the docs. The JWT secret falls back to the webhook
key, so with the defaults anyone can forge a doctor token. Nothing here ever prints a secret value.
"""
import os
from typing import List, Mapping

PUBLIC_DEFAULT_KEY = "dev_local_gateway_key_secret_123"
MIN_WEBHOOK_KEY_LENGTH = 24
MIN_JWT_SECRET_LENGTH = 32


def is_production(env: Mapping[str, str] = os.environ) -> bool:
    """Production = explicit MEDASSIST_ENV, a Render deployment, or a real database behind the gateway."""
    if env.get("MEDASSIST_ENV", "").strip().lower() in {"production", "prod"}:
        return True
    if env.get("RENDER"):
        return True
    try:
        from repositories.store import _use_postgres

        return bool(_use_postgres())
    except Exception:
        return False


def find_secret_problems(env: Mapping[str, str] = os.environ) -> List[str]:
    """Names the environment variables that are unsafe and why. Never includes a value."""
    problems: List[str] = []
    key = (env.get("MEDASSIST_WEBHOOK_KEY") or "").strip()
    jwt = (env.get("MEDASSIST_JWT_SECRET") or "").strip()

    if not key:
        problems.append("MEDASSIST_WEBHOOK_KEY is not set")
    elif key == PUBLIC_DEFAULT_KEY or key.startswith("dev_local"):
        problems.append("MEDASSIST_WEBHOOK_KEY is still the public development default")
    elif len(key) < MIN_WEBHOOK_KEY_LENGTH:
        problems.append(f"MEDASSIST_WEBHOOK_KEY is shorter than {MIN_WEBHOOK_KEY_LENGTH} characters")

    if not jwt:
        problems.append("MEDASSIST_JWT_SECRET is not set (it must be a separate secret from the webhook key)")
    elif jwt == PUBLIC_DEFAULT_KEY or jwt.startswith("dev_local"):
        problems.append("MEDASSIST_JWT_SECRET is still the public development default")
    elif jwt == key:
        problems.append("MEDASSIST_JWT_SECRET must differ from MEDASSIST_WEBHOOK_KEY")
    elif len(jwt) < MIN_JWT_SECRET_LENGTH:
        problems.append(f"MEDASSIST_JWT_SECRET is shorter than {MIN_JWT_SECRET_LENGTH} characters")

    return problems


def assert_secure_configuration(env: Mapping[str, str] = os.environ) -> None:
    """Called at gateway startup. Local development and tests are not affected."""
    if not is_production(env):
        return
    problems = find_secret_problems(env)
    if problems:
        raise RuntimeError(
            "Refusing to start: insecure production configuration. "
            + "; ".join(problems)
            + ". Set strong random values (for example `python -c \"import secrets; print(secrets.token_urlsafe(48))\"`)."
        )
