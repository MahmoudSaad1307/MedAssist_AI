from typing import List, Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict
from core.security import require_roles
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["Doctors, Specialties & Admin"])


class CreateDoctorRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str
    full_name_en: Optional[str] = None
    specialty: str
    specialty_id: str = "spec_internal"
    branch_id: str = "branch_cairo"
    title_ar: str = "أخصائي"
    bio_ar: str = ""
    qualifications_ar: str = ""
    experience_years: int = 5
    consultation_fee: int = 350
    languages: List[str] = ["ar"]
    working_days_ar: str = "السبت – الأربعاء"


class AddReviewRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_name: str
    rating: int
    comment: str = ""


@router.get("/specialties")
def list_specialties():
    return {"specialties": ClinicRepository.list_specialties()}


@router.get("/branches")
def list_branches():
    return {"branches": ClinicRepository.list_branches()}


@router.get("/doctors")
def list_doctors(
    specialty_id: Optional[str] = None,
    branch_id: Optional[str] = None,
    q: Optional[str] = None,
):
    return {"doctors": ClinicRepository.list_doctors(specialty_id=specialty_id, branch_id=branch_id, search=q)}


@router.get("/doctors/{doctor_id}")
def get_doctor(doctor_id: str):
    return ClinicRepository.get_doctor(doctor_id)


@router.post("/doctors/{doctor_id}/reviews", status_code=201)
def add_doctor_review(doctor_id: str, request: Request, req: AddReviewRequest):
    require_roles(request, "patient", "doctor", "admin")
    rating = max(1, min(5, req.rating))
    return ClinicRepository.add_doctor_review(doctor_id, req.patient_name, rating, req.comment)


@router.post("/admin/doctors", status_code=201)
def admin_create_doctor(request: Request, req: CreateDoctorRequest):
    user = require_roles(request, "admin")
    doc = ClinicRepository.create_doctor(req.model_dump())
    StoreRepository.write_audit(
        actor=user["sub"] if user else "admin_key",
        action="doctor_created",
        workflow_id="admin-doctors",
        entity_type="doctor",
        entity_id=doc["doctor_id"],
    )
    return doc


@router.get("/admin/users")
def admin_list_users(request: Request):
    require_roles(request, "admin")
    return {"users": ClinicRepository.list_users()}
