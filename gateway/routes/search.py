from typing import Optional
from fastapi import APIRouter, Request
from core.security import get_request_user
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["Global Clinic Search"])


@router.get("/search")
def global_search(request: Request, q: str = "", scope: Optional[str] = None):
    query = q.strip().lower()
    user = get_request_user(request)
    role = user.get("role") if user else "guest"

    doctors = ClinicRepository.list_doctors(search=query if query else None)
    specialties = [
        s
        for s in ClinicRepository.list_specialties()
        if not query
        or query in s["name_ar"].lower()
        or query in s["name_en"].lower()
        or query in s["description_ar"].lower()
    ]

    patients = []
    if role in ("doctor", "admin"):
        patient_page = StoreRepository.list_patients(search=query if query else None, limit=15)
        patients = patient_page.get("items", [])

    return {
        "query": q,
        "doctors": doctors[:10],
        "specialties": specialties[:10],
        "patients": patients[:10],
    }
