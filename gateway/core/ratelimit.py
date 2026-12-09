"""Rate limiting setup backed by slowapi."""
from __future__ import annotations

import os

from fastapi import Request
from fastapi.responses import JSONResponse
from slowapi import Limiter
from slowapi.errors import RateLimitExceeded
from slowapi.util import get_remote_address


def _rate_limit_enabled() -> bool:
    raw = os.getenv("MEDASSIST_RATE_LIMIT_ENABLED", "true").strip().lower()
    return raw not in {"0", "false", "no", "off"}


limiter = Limiter(
    key_func=get_remote_address,
    enabled=_rate_limit_enabled(),
)


def reset_rate_limits() -> None:
    """Clear in-memory rate-limit counters (used in test fixtures)."""
    storage = getattr(limiter, "_storage", None)
    if storage is not None and hasattr(storage, "reset"):
        storage.reset()


async def rate_limit_exceeded_handler(request: Request, exc: RateLimitExceeded) -> JSONResponse:
    return JSONResponse(
        status_code=429,
        content={
            "error": "Too many requests. Please wait and try again.",
            "code": "RATE_LIMITED",
        },
    )
