"""Future doctor slots built from doctor_schedules and doctor_time_off (fallback window in non-prod only)."""

import logging
from datetime import date, datetime, time, timedelta

import psycopg
from psycopg import sql

from app import db
from app.config import settings
from app.doctors import bookable_doctors
from app.timeutil import EGYPT, now

log = logging.getLogger(__name__)

DAYS_AHEAD = 21
FIRST_SLOT = time(9, 0)
LAST_SLOT = time(19, 30)
SLOT_LENGTH = timedelta(minutes=30)


def _load_schedules(doctor_ids: list[str]) -> tuple[dict[str, list[dict]], dict[str, list[dict]]]:
    """Load active weekly schedules and time-off intervals per doctor_id."""
    if not doctor_ids:
        return {}, {}

    schedules: list[dict] = []
    time_off: list[dict] = []

    if settings.team_schema:
        try:
            schedules = db.query(
                sql.SQL(
                    """SELECT doctor_id, weekday, start_time, end_time, slot_minutes
                       FROM {} WHERE is_active = true AND doctor_id = ANY(%s)"""
                ).format(sql.SQL("{}.{}").format(sql.Identifier(settings.team_schema), sql.Identifier("doctor_schedules"))),
                [doctor_ids],
            )
            time_off = db.query(
                sql.SQL(
                    "SELECT doctor_id, start_at, end_at FROM {} WHERE doctor_id = ANY(%s)"
                ).format(sql.SQL("{}.{}").format(sql.Identifier(settings.team_schema), sql.Identifier("doctor_time_off"))),
                [doctor_ids],
            )
        except psycopg.Error:
            log.debug("TEAM_SCHEMA schedule tables not found; checking local schema")

    if not schedules:
        try:
            schedules = db.query(
                """SELECT doctor_id, weekday, start_time, end_time, slot_minutes
                   FROM doctor_schedules WHERE is_active = true AND doctor_id = ANY(%s)""",
                [doctor_ids],
            )
        except psycopg.Error:
            schedules = []

    if not time_off:
        try:
            time_off = db.query(
                "SELECT doctor_id, start_at, end_at FROM doctor_time_off WHERE doctor_id = ANY(%s)",
                [doctor_ids],
            )
        except psycopg.Error:
            time_off = []

    by_doc_sched: dict[str, list[dict]] = {}
    for row in schedules:
        by_doc_sched.setdefault(row["doctor_id"], []).append(row)

    by_doc_off: dict[str, list[dict]] = {}
    for row in time_off:
        by_doc_off.setdefault(row["doctor_id"], []).append(row)

    return by_doc_sched, by_doc_off


def _overlaps_time_off(start_at: datetime, end_at: datetime, blocks: list[dict]) -> bool:
    for block in blocks:
        if start_at < block["end_at"] and end_at > block["start_at"]:
            return True
    return False


def add_future_slots(today: date | None = None) -> None:
    today = today or now().date()
    doctors = [doctor["doctor_id"] for doctor in bookable_doctors()]
    if not doctors:
        return

    by_doc_sched, by_doc_off = _load_schedules(doctors)
    slots: list[tuple[str, str, datetime, datetime]] = []

    for doctor_id in doctors:
        doc_rules = by_doc_sched.get(doctor_id, [])
        doc_blocks = by_doc_off.get(doctor_id, [])

        if doc_rules:
            for day_number in range(DAYS_AHEAD):
                target_day = today + timedelta(days=day_number)
                weekday = target_day.weekday()
                for rule in doc_rules:
                    if int(rule["weekday"]) != weekday:
                        continue
                    step = timedelta(minutes=int(rule.get("slot_minutes") or 30))
                    window_start = datetime.combine(target_day, rule["start_time"], EGYPT)
                    window_end = datetime.combine(target_day, rule["end_time"], EGYPT)
                    cursor = window_start
                    while cursor + step <= window_end:
                        slot_end = cursor + step
                        if not _overlaps_time_off(cursor, slot_end, doc_blocks):
                            slot_id = f"slot_{cursor:%Y%m%d_%H%M}_{doctor_id}"
                            slots.append((slot_id, doctor_id, cursor, slot_end))
                        cursor += step
        elif not settings.is_production:
            # Non-production fallback for doctors without configured weekly rules yet.
            for day_number in range(DAYS_AHEAD):
                start = datetime.combine(today + timedelta(days=day_number), FIRST_SLOT, EGYPT)
                while start.time() <= LAST_SLOT:
                    slot_end = start + SLOT_LENGTH
                    if not _overlaps_time_off(start, slot_end, doc_blocks):
                        slot_id = f"slot_{start:%Y%m%d_%H%M}_{doctor_id}"
                        slots.append((slot_id, doctor_id, start, slot_end))
                    start += SLOT_LENGTH

    if not slots:
        return

    with db.transaction() as conn:
        conn.cursor().executemany(
            """INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (slot_id) DO NOTHING""",
            slots,
        )
