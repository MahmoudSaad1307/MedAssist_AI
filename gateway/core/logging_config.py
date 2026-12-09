"""Structured JSON logging with PHI scrubbing and optional Sentry error capture."""
from __future__ import annotations

import logging
import os
import re
from typing import Any, Dict, MutableMapping

_PHI_KEYS = {
    "full_name",
    "patient_name",
    "email",
    "phone",
    "dob",
    "date_of_birth",
    "transcript",
    "audio_transcript",
    "extracted_text",
    "summary_text",
    "raw_notes",
    "confirmed_text",
    "reason_ar",
    "reason_en",
    "edited_text",
    "password",
    "current_password",
    "new_password",
    "token",
    "refresh_token",
    "access_token",
    "authorization",
    "cookie",
    "x_medassist_key",
    "totp_code",
}

_JWT_RE = re.compile(r"eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")
_EMAIL_RE = re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")


def _scrub_string(value: str) -> str:
    value = _JWT_RE.sub("[REDACTED_JWT]", value)
    value = _EMAIL_RE.sub("[REDACTED_EMAIL]", value)
    return value


def scrub_phi_value(obj: Any, key_hint: str = "") -> Any:
    """Recursively redact sensitive clinical/PII/credential fields before logging or telemetry."""
    if key_hint.lower() in _PHI_KEYS:
        return "[REDACTED]"
    if isinstance(obj, dict):
        return {k: scrub_phi_value(v, str(k)) for k, v in obj.items()}
    if isinstance(obj, list):
        return [scrub_phi_value(item) for item in obj]
    if isinstance(obj, str):
        return _scrub_string(obj)
    return obj


def scrub_phi_processor(_logger: Any, _method_name: str, event_dict: MutableMapping[str, Any]) -> MutableMapping[str, Any]:
    for key in list(event_dict.keys()):
        event_dict[key] = scrub_phi_value(event_dict[key], key)
    return event_dict


def _sentry_before_send(event: Dict[str, Any], _hint: Dict[str, Any]) -> Dict[str, Any]:
    return scrub_phi_value(event)


def configure_logging(is_production: bool = False) -> None:
    """Configure structlog JSON logging (when installed) + optional Sentry without PII."""
    level = logging.INFO if is_production else logging.DEBUG

    try:
        import structlog  # type: ignore

        processors = [
            structlog.contextvars.merge_contextvars,
            structlog.stdlib.add_log_level,
            structlog.stdlib.add_logger_name,
            structlog.processors.TimeStamper(fmt="iso", utc=True),
            scrub_phi_processor,
            structlog.processors.JSONRenderer() if is_production else structlog.dev.ConsoleRenderer(),
        ]
        structlog.configure(
            processors=processors,
            wrapper_class=structlog.stdlib.BoundLogger,
            logger_factory=structlog.stdlib.LoggerFactory(),
            cache_logger_on_first_use=True,
        )
    except ImportError:
        logging.basicConfig(
            level=level,
            format="%(asctime)s %(levelname)s %(name)s: %(message)s",
        )

    sentry_dsn = os.getenv("SENTRY_DSN", "").strip()
    if sentry_dsn:
        try:
            import sentry_sdk  # type: ignore

            sentry_sdk.init(
                dsn=sentry_dsn,
                send_default_pii=False,
                before_send=_sentry_before_send,
                traces_sample_rate=float(os.getenv("SENTRY_TRACES_SAMPLE_RATE", "0.1")),
                environment=os.getenv("MEDASSIST_ENV", "local"),
            )
        except ImportError:
            pass
