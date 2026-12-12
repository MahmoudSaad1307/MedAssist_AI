import re
from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict
from typing import Optional, Dict, Any, List
from core.deps import roles
from core.errors import AppError
from core.ownership import require_patient_access
from core.ratelimit import limiter
from clients.ollama_client import generate_llm_completion
from clients.tts_engine import synthesize_sections
from repositories.store import StoreRepository

router = APIRouter(prefix="/api/patients", tags=["Patients (P1–P4)"])

DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")

SUMMARY_RESPONSE_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "summary": {"type": "string"},
        "sections": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "heading": {"type": "string"},
                    "text": {"type": "string"},
                },
                "required": ["heading", "text"],
            },
        },
    },
    "required": ["summary", "sections"],
}


class RegisterPatientRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    full_name: str
    date_of_birth: str
    gender: str
    phone: Optional[str] = None
    email: Optional[str] = None
    language: str = "ar"
    address: Optional[str] = None


class SummarizePatientRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str = "ar"


class ReadAloudRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    language: str = "ar"
    speed: Optional[float] = 1.0


def build_deidentified_clinical_prompt(
    patient: Dict[str, Any],
    language: str,
    clinical_context: Optional[Dict[str, List[Dict[str, Any]]]] = None,
) -> str:
    """
    Contract 5.2 privacy rule: Send as little patient information as possible.
    Use IDs, NEVER full_name, phone, email, or address.
    """
    conditions = [
        f"{c['condition']} (status: {c.get('status', 'active')}, since: {c.get('diagnosed_on', 'unknown')})"
        for c in patient.get("medical_history", [])
    ]
    meds = [
        f"{m['name']} {m['dose']} ({m['frequency']})"
        for m in patient.get("medications", [])
    ]
    visits = [
        f"{v.get('visited_at', '')}: {v.get('reason', '')} - {v.get('summary_text', '')}"
        for v in patient.get("visits", [])
    ]
    ctx = clinical_context or {}
    labs = [
        f"{o.get('test_name', 'Lab')}: {o.get('value', '')} {o.get('unit', '')} (flag: {o.get('flag', 'normal')})"
        for o in ctx.get("observations", [])
    ]
    symptoms = [
        s.get("raw_text", "").strip()
        for s in ctx.get("symptoms", [])
        if s.get("raw_text")
    ]
    lines = [
        f"Patient ID: {patient['patient_id']}",
        f"Target Language: {language}",
        f"Conditions: {'; '.join(conditions) if conditions else 'None recorded'}",
        f"Medications: {'; '.join(meds) if meds else 'None recorded'}",
        f"Recent Visits: {'; '.join(visits) if visits else 'None recorded'}",
    ]
    if labs:
        lines.append(f"Validated Labs: {'; '.join(labs[:10])}")
    if symptoms:
        lines.append(f"Reported Symptoms: {'; '.join(symptoms[:5])}")
    return "\n".join(lines)


@router.post("", status_code=201)
def register_patient(req: RegisterPatientRequest, user: dict = Depends(roles("doctor", "admin"))):
    if not req.full_name or not req.full_name.strip():
        raise AppError(400, "INVALID_INPUT", "full_name is required")
    if not req.date_of_birth or not DATE_RE.match(req.date_of_birth):
        raise AppError(400, "INVALID_INPUT", "date_of_birth must be in YYYY-MM-DD format")
    if req.gender not in ("male", "female", "other"):
        raise AppError(400, "INVALID_INPUT", "gender must be 'male', 'female', or 'other'")
    if req.language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    created = StoreRepository.create_patient(
        {
            "full_name": req.full_name.strip(),
            "date_of_birth": req.date_of_birth,
            "gender": req.gender,
            "phone": req.phone.strip() if req.phone else None,
            "email": req.email.strip() if req.email else None,
            "language": req.language,
            "address": req.address.strip() if req.address else None,
        }
    )

    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="patient_registered",
        workflow_id="patient-registration",
        entity_type="patient",
        entity_id=created["patient_id"],
    )

    return created


@router.get("")
def list_patients(search: Optional[str] = None, limit: int = 50, _user: dict = Depends(roles("doctor", "admin"))):
    if limit < 1 or limit > 100:
        raise AppError(400, "INVALID_INPUT", "limit must be between 1 and 100")
    return StoreRepository.list_patients(search=search, limit=limit)


@router.get("/{patient_id}")
def get_patient(patient_id: str, request: Request, language: Optional[str] = None):
    require_patient_access(request, patient_id)
    pat = StoreRepository.get_patient(patient_id)
    lang = language if language in ("ar", "en") else pat["language"]
    pat["latest_summary"] = StoreRepository.get_latest_summary(patient_id, lang)
    return pat


@router.post("/{patient_id}/summary", status_code=201)
@limiter.limit("30/minute")
async def summarize_patient(patient_id: str, request: Request, req: SummarizePatientRequest):
    user = require_patient_access(request, patient_id)
    if req.language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    pat = StoreRepository.get_patient(patient_id)
    clinical_context = StoreRepository.get_clinical_context(patient_id)
    user_prompt = build_deidentified_clinical_prompt(pat, req.language, clinical_context)
    system_prompt = (
        "You summarize a patient medical record in clear Arabic plain language while keeping medicine names strictly in English (e.g., Metformin HCl, Lisinopril). "
        "Use ONLY the given clinical information. Never invent facts. "
        "No diagnosis, no prescriptions, no treatment changes. Output JSON only."
    )

    llm_res = await generate_llm_completion(
        workflow_id="patient-summarization",
        prompt_version="summary_v1",
        system_prompt=system_prompt,
        user_prompt=user_prompt,
        response_schema=SUMMARY_RESPONSE_SCHEMA,
        temperature=0.2,
    )

    output = llm_res["output"]
    saved = StoreRepository.save_patient_summary(
        patient_id=patient_id,
        language=req.language,
        summary_text=output["summary"],
        sections=output["sections"],
        model=llm_res["model"],
        prompt_version=llm_res["prompt_version"],
    )

    StoreRepository.write_audit(
        actor=user["sub"],
        action="patient_summary_drafted",
        workflow_id="patient-summarization",
        entity_type="patient_summary",
        entity_id=saved["summary_id"],
        model=llm_res["model"],
        prompt_version=llm_res["prompt_version"],
    )

    return saved


@router.post("/{patient_id}/readaloud")
@limiter.limit("30/minute")
def generate_readaloud(patient_id: str, request: Request, req: ReadAloudRequest):
    user = require_patient_access(request, patient_id)
    if req.language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    # Verify patient exists
    StoreRepository.get_patient(patient_id)

    summary_doc = StoreRepository.get_latest_summary(patient_id, req.language)
    if not summary_doc or summary_doc["approval_status"] != "approved":
        raise AppError(
            403,
            "CONTENT_NOT_APPROVED",
            "Patient summary is awaiting doctor approval and cannot be voiced yet",
        )

    tts_result = synthesize_sections(
        sections=summary_doc["sections"],
        language=req.language,
        speed=req.speed,
        file_prefix=f"readaloud_{patient_id}_{req.language}",
    )

    StoreRepository.write_audit(
        actor=user["sub"],
        action="readaloud_generated",
        workflow_id="record-readaloud",
        entity_type="patient_summary",
        entity_id=summary_doc["summary_id"],
    )

    return {
        "patient_id": patient_id,
        "summary_id": summary_doc["summary_id"],
        "language": req.language,
        "speed": 1.0 if req.speed is None else float(req.speed),
        "audio_url": tts_result["audio_url"],
        "duration_seconds": tts_result["duration_seconds"],
        "transcript": tts_result["transcript"],
        "sections": tts_result["sections"],
        "reviewed_by": summary_doc["reviewed_by"],
        "reviewed_at": summary_doc["reviewed_at"],
    }
