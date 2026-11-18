"""Small input-checking helpers shared by every service.

Each helper raises ApiError(400, ...) with a readable `details` list, so the
caller always gets { "error", "code", "details" } and never a crash.
"""
from __future__ import annotations

from typing import Any, Iterable

from app.errors import ApiError, invalid_input

LANGUAGES = ("ar", "en")


def _blank(value: Any) -> bool:
    return value is None or (isinstance(value, str) and value.strip() == "")


def require(body: dict, *fields: str) -> None:
    missing = [f for f in fields if _blank(body.get(f))]
    if missing:
        raise invalid_input("Missing required field(s)", [f"{f} is required" for f in missing])


def check_enum(value: Any, allowed: Iterable[str], field: str, *, allow_none: bool = False) -> None:
    if value is None and allow_none:
        return
    allowed = tuple(allowed)
    if value not in allowed:
        raise invalid_input(f"{field} has a wrong value", [f"{field} must be one of: {', '.join(allowed)}"])


def check_language(value: Any, field: str = "language", *, allow_none: bool = False) -> None:
    """Languages other than ar/en give UNSUPPORTED_LANGUAGE where the contract lists it."""
    if value is None and allow_none:
        return
    if _blank(value):
        raise invalid_input("Missing required field(s)", [f"{field} is required"])
    if value not in LANGUAGES:
        raise ApiError(400, "UNSUPPORTED_LANGUAGE", "Language is not supported",
                       [f"{field} must be 'ar' or 'en'"])


def int_in_range(value: Any, field: str, lo: int, hi: int, default: int | None = None) -> int:
    if value is None:
        if default is None:
            raise invalid_input("Missing required field(s)", [f"{field} is required"])
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise invalid_input(f"{field} must be a whole number", [f"{field} must be an integer"])
    if not lo <= value <= hi:
        raise invalid_input(f"{field} is out of range", [f"{field} must be between {lo} and {hi}"])
    return value


def max_len(value: str | None, field: str, limit: int) -> None:
    if value is not None and len(value) > limit:
        raise invalid_input(f"{field} is too long", [f"{field} must be at most {limit} characters"])
