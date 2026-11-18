"""Date and time helpers.

All timestamps leave the API as ISO 8601 with the Egypt offset, e.g. 2026-11-10T09:30:00+02:00.
We use the IANA zone Africa/Cairo (see contract open item #2: Egypt has summer time, so
from roughly April to October the offset is +03:00). Change APP_TIMEZONE if the team decides.
"""
from __future__ import annotations

import re
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from app.config import settings
from app.errors import invalid_input

TZ = ZoneInfo(settings.APP_TIMEZONE)

_DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
_HHMM_RE = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")

EN_DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]
EN_MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
AR_DAYS = ["الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"]
AR_MONTHS = ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو",
             "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"]


def now() -> datetime:
    return datetime.now(TZ)


def today() -> date:
    return now().date()


def iso(value: datetime | None) -> str | None:
    """Format a timestamp the way the contract wants it (seconds precision, with offset)."""
    if value is None:
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=TZ)
    return value.astimezone(TZ).replace(microsecond=0).isoformat()


def iso_date(value: date | None) -> str | None:
    return value.isoformat() if value else None


def parse_date(value: str | None, field: str) -> date:
    if not isinstance(value, str) or not _DATE_RE.match(value):
        raise invalid_input(f"{field} must be a date in YYYY-MM-DD format", [f"{field}: expected YYYY-MM-DD"])
    try:
        return date.fromisoformat(value)
    except ValueError:
        raise invalid_input(f"{field} is not a real date", [f"{field}: not a real date"])


def is_hhmm(value: object) -> bool:
    return isinstance(value, str) and bool(_HHMM_RE.match(value))


def local_midnight(d: date) -> datetime:
    return datetime.combine(d, time(0, 0), tzinfo=TZ)


def day_range(date_from: date, date_to: date) -> tuple[datetime, datetime]:
    """[start of date_from, start of the day after date_to) in local time."""
    return local_midnight(date_from), local_midnight(date_to + timedelta(days=1))


def human_date(d: date, language: str) -> str:
    if language == "ar":
        return f"{AR_DAYS[d.weekday()]} {d.day} {AR_MONTHS[d.month - 1]}"
    return f"{EN_DAYS[d.weekday()]} {d.day} {EN_MONTHS[d.month - 1]}"


def human_time(dt: datetime) -> str:
    return dt.astimezone(TZ).strftime("%H:%M")
