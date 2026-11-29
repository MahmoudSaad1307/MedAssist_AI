"""Patient and doctor checks. Uses our local tables until Mahmoud's patient records exist."""

from app import db
from app.errors import AppError


def require_patient(patient_id: str) -> None:
    if db.query_one("SELECT 1 FROM patients WHERE patient_id = %s", [patient_id]) is None:
        raise AppError(404, "PATIENT_NOT_FOUND", "Patient not found")


def require_doctor(doctor_id: str) -> None:
    if db.query_one("SELECT 1 FROM doctors WHERE doctor_id = %s", [doctor_id]) is None:
        raise AppError(404, "DOCTOR_NOT_FOUND", "Doctor not found")
