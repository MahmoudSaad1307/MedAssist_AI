"""Patient and doctor checks, on this service's tables. With TEAM_SCHEMA, a patient or doctor the team knows but
this service doesn't yet (a new sign-up, a doctor the admin added) is copied from the team's tables first."""

from app import db
from app.doctors import sync_doctors
from app.errors import AppError
from app.seed import add_future_slots
from app.team import import_patient


def require_patient(patient_id: str) -> None:
    if db.query_one("SELECT 1 FROM patients WHERE patient_id = %s", [patient_id]) is None:
        if not import_patient(patient_id):
            raise AppError(404, "PATIENT_NOT_FOUND", "Patient not found")


def require_doctor(doctor_id: str) -> None:
    if db.query_one("SELECT 1 FROM doctors WHERE doctor_id = %s", [doctor_id]) is None:
        sync_doctors()
        if db.query_one("SELECT 1 FROM doctors WHERE doctor_id = %s", [doctor_id]) is None:
            raise AppError(404, "DOCTOR_NOT_FOUND", "Doctor not found")
        # A doctor the admin has just added gets free slots now, not at the next 10-minute sync.
        add_future_slots()
