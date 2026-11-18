"""Logging setup. Request bodies are NEVER logged (contract rule 2.7)."""
from __future__ import annotations

import logging
import sys

from app.config import settings


def setup_logging() -> None:
    level = getattr(logging, settings.LOG_LEVEL.upper(), logging.INFO)
    root = logging.getLogger()
    if any(getattr(h, "_medassist", False) for h in root.handlers):
        root.setLevel(level)
        return
    handler = logging.StreamHandler(sys.stdout)
    handler.setFormatter(logging.Formatter("%(asctime)s %(levelname)-7s %(name)s | %(message)s", "%H:%M:%S"))
    handler._medassist = True  # type: ignore[attr-defined]
    root.addHandler(handler)
    root.setLevel(level)
    # Third-party libraries are noisy at DEBUG; keep them at WARNING.
    for noisy in ("httpx", "httpcore", "psycopg.pool", "multipart"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
