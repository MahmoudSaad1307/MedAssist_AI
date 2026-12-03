"""The team's patients and doctors (Mahmoud's tables in the shared database, TEAM_SCHEMA).

This service's appointments, reminders and check-ins point at its own patients and doctors tables, so the team's
rows are copied there: a patient the first time they book or open their appointments, reminders or reminder settings
(require_patient in patients.py), and the doctors at start-up and every 10 minutes
(sync_doctors in doctors.py). Without TEAM_SCHEMA (the service's own database) nothing is read from the team.
"""

import logging

import psycopg
from psycopg import sql

from app import db
from app.config import settings

log = logging.getLogger(__name__)


def _team(table: str) -> sql.Composed:
    return sql.SQL("{}.{}").format(sql.Identifier(settings.team_schema), sql.Identifier(table))


def import_patient(patient_id: str) -> bool:
    """Copy one patient from the team's table. Returns whether the team knows them."""
    if not settings.team_schema:
        return False
    try:
        with db.transaction() as conn:
            row = conn.execute(
                sql.SQL("SELECT patient_id, full_name FROM {} WHERE patient_id = %s").format(_team("patients")),
                [patient_id],
            ).fetchone()
            if row is None:
                return False
            conn.execute(
                """INSERT INTO patients (patient_id, patient_name) VALUES (%s, %s)
                   ON CONFLICT (patient_id) DO UPDATE SET patient_name = EXCLUDED.patient_name""",
                [row["patient_id"], row["full_name"]],
            )
    except psycopg.Error:
        log.exception("Could not read the team's patients table")
        return False
    log.info("Patient %s copied from the team's records", patient_id)  # ids only
    return True


def team_doctors() -> list[dict] | None:
    """The team's doctors in this service's shape, or None without TEAM_SCHEMA (or when the table can't be read).

    The English name and specialty are what M1 uses; the specialty comes from the team's specialties table.
    """
    if not settings.team_schema:
        return None
    try:
        return db.query(
            sql.SQL(
                """SELECT d.doctor_id,
                          COALESCE(d.full_name_en, d.full_name) AS doctor_name,
                          d.full_name AS doctor_name_ar,
                          COALESCE(s.name_en, d.specialty) AS specialty,
                          COALESCE(d.is_accepting_bookings, true) AS accepting_bookings
                   FROM {} d LEFT JOIN {} s ON s.specialty_id = d.specialty_id
                   ORDER BY d.doctor_id"""
            ).format(_team("doctors"), _team("specialties"))
        )
    except psycopg.Error:
        log.exception("Could not read the team's doctors table")
        return None
