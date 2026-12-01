"""All times are Egypt time with a fixed +02:00 offset (api-contract.md 2.5)."""

from datetime import date, datetime, time, timedelta, timezone

EGYPT = timezone(timedelta(hours=2))


def now() -> datetime:
    return datetime.now(EGYPT).replace(microsecond=0)


def to_text(moment: datetime | None) -> str | None:
    """Format a time like 2026-11-10T09:00:00+02:00, the way the contract wants it."""
    if moment is None:
        return None
    return moment.astimezone(EGYPT).isoformat(timespec="seconds")


def start_of(day: date) -> datetime:
    """Midnight at the start of a day, Egypt time."""
    return datetime.combine(day, time(0, 0), EGYPT)


def day_text(moment: datetime) -> str:
    return moment.astimezone(EGYPT).strftime("%Y-%m-%d")


def clock_text(moment: datetime) -> str:
    return moment.astimezone(EGYPT).strftime("%H:%M")


def part_of_day(moment: datetime | time) -> str:
    """morning is before 12:00, afternoon 12:00–17:00, evening after 17:00 (same as the page's mock).
    A datetime is read in Egypt time; a clock time like 16:00 is taken as it is."""
    hour = moment.astimezone(EGYPT).hour if isinstance(moment, datetime) else moment.hour
    if hour < 12:
        return "morning"
    if hour < 17:
        return "afternoon"
    return "evening"
