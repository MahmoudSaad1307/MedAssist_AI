"""The team's patients and doctors (Mahmoud's tables in the shared database, TEAM_SCHEMA).

This service's appointments, reminders and check-ins point at its own patients and doctors tables, so the team's
rows are copied there: a patient the first time they book or open their appointments, reminders or reminder settings
(require_patient in patients.py), and the doctors at start-up and every 10 minutes
(sync_doctors in doctors.py). Without TEAM_SCHEMA (the service's own database) nothing is read from the team.
"""

import logging

import psycopg
from psycopg import sql

from app import db, gateway
from app.config import settings
from app.errors import AppError

log = logging.getLogger(__name__)


def _team(table: str) -> sql.Composed:
    return sql.SQL("{}.{}").format(sql.Identifier(settings.team_schema), sql.Identifier(table))


def _upsert_local_patient(patient_id: str, full_name: str) -> None:
    with db.transaction() as conn:
        conn.execute(
            """INSERT INTO patients (patient_id, patient_name) VALUES (%s, %s)
               ON CONFLICT (patient_id) DO UPDATE SET patient_name = EXCLUDED.patient_name""",
            [patient_id, full_name],
        )


def import_patient(patient_id: str) -> bool:
    """Copy one patient from the team's table or gateway. Returns whether the team knows them.

    Infrastructure errors (SQL or gateway unavailability) raise 503 so they are never masked as
    404 PATIENT_NOT_FOUND.
    """
    if settings.team_schema:
        try:
            row = db.query_one(
                sql.SQL("SELECT patient_id, full_name FROM {} WHERE patient_id = %s").format(_team("patients")),
                [patient_id],
            )
        except psycopg.Error:
            log.exception("Could not read the team's patients table")
            raise AppError(503, "INTERNAL_ERROR", "Patient directory is unavailable") from None
        if row is not None:
            _upsert_local_patient(row["patient_id"], row["full_name"])
            log.info("Patient %s copied from the team's records", patient_id)  # ids only
            return True

    if settings.gateway_url:
        remote = gateway.get_patient(patient_id)
        if remote is not None:
            _upsert_local_patient(remote["patient_id"], remote["full_name"])
            log.info("Patient %s copied from the gateway", patient_id)  # ids only
            return True

    return False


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
