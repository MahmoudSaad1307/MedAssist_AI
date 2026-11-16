from datetime import datetime, timezone, timedelta

CAIRO_TZ = timezone(timedelta(hours=2))


def now_cairo_iso() -> str:
    """Returns current timestamp in Egypt time (+02:00) with seconds precision."""
    return datetime.now(CAIRO_TZ).isoformat(timespec="seconds")


def today_cairo_str() -> str:
    """Returns today's date in YYYY-MM-DD format in Egypt time (+02:00)."""
    return datetime.now(CAIRO_TZ).strftime("%Y-%m-%d")

