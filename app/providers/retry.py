"""Shared retry policy for hosted AI providers (Groq LLM, embeddings).

Rate limits (HTTP 429) and short provider outages (5xx, timeouts, dropped connections) are
usually over within seconds, so they are retried with backoff instead of failing the request.
Other errors (401 bad key, 400 bad request, 404 unknown model) are never retried.
"""
from __future__ import annotations

import logging
import time
from typing import Mapping

from app.config import settings

log = logging.getLogger("medassist.retry")

RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})

# Tests replace this with a no-op so they don't actually wait.
sleep = time.sleep


def _parse_seconds(value: str | None) -> float | None:
    """'7', '7.5', '7.66s', '1m30s', '250ms' -> seconds. None when it can't be read."""
    if not value:
        return None
    v = value.strip().lower()
    try:
        return float(v)
    except ValueError:
        pass
    total, num = 0.0, ""
    i = 0
    try:
        while i < len(v):
            ch = v[i]
            if ch.isdigit() or ch == ".":
                num += ch
            elif v.startswith("ms", i):
                total += float(num) / 1000
                num = ""
                i += 1
            elif ch in "hms":
                total += float(num) * {"h": 3600, "m": 60, "s": 1}[ch]
                num = ""
            else:
                return None
            i += 1
    except ValueError:
        return None
    return total if not num else None


def wait_seconds(attempt: int, headers: Mapping[str, str] | None = None) -> float:
    """How long to wait before retry number `attempt` (1-based).

    Uses the provider's retry-after (or Groq's x-ratelimit-reset-* hint) when present,
    otherwise exponential backoff 1s, 2s, 4s ... Always capped at PROVIDER_RETRY_MAX_WAIT_SECONDS.
    """
    hint = None
    if headers:
        for name in ("retry-after", "x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
            hint = _parse_seconds(headers.get(name))
            if hint is not None:
                break
    wait = hint + 0.25 if hint is not None else float(2 ** (attempt - 1))
    return max(0.0, min(wait, settings.PROVIDER_RETRY_MAX_WAIT_SECONDS))


def pause(what: str, attempt: int, reason: str, headers: Mapping[str, str] | None = None) -> None:
    secs = wait_seconds(attempt, headers)
    log.warning("%s: %s, retry %d/%d in %.1fs", what, reason, attempt, settings.PROVIDER_MAX_RETRIES, secs)
    sleep(secs)
