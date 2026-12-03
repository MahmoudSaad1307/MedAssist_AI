"""X-MedAssist-Key header check (contract Part 2.2 / 6.3: missing or wrong key -> 401)."""
from __future__ import annotations

import logging
import secrets

from fastapi import Security
from fastapi.security import APIKeyHeader

from app.config import settings
from app.errors import ApiError

log = logging.getLogger("medassist.security")

api_key_header = APIKeyHeader(name="X-MedAssist-Key", auto_error=False,
                              description="Shared key from your .env (MEDASSIST_API_KEY)")


def require_api_key(key: str | None = Security(api_key_header)) -> None:
    expected = settings.MEDASSIST_API_KEY
    if not expected:
        log.error("MEDASSIST_API_KEY is empty in .env - refusing all requests until it is set.")
        raise ApiError(401, "UNAUTHORIZED", "Server key is not configured")
    if not key or not secrets.compare_digest(key.encode(), expected.encode()):
        raise ApiError(401, "UNAUTHORIZED", "Missing or wrong X-MedAssist-Key header")
