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


class AddHistoryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    condition: str
    diagnosed_on: Optional[str] = None
    status: str = "active"
    notes: Optional[str] = None


class AddMedicationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: str
    dose: str
    frequency: str
    since: Optional[str] = None
    instructions: Optional[str] = None


class AddVisitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reason: str
    summary_text: Optional[str] = None
    doctor_id: Optional[str] = None


def _require_non_empty(value: Optional[str], field: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        raise AppError(400, "INVALID_INPUT", f"{field} is required")
    return cleaned


def _validate_optional_date(value: Optional[str], field: str) -> Optional[str]:
    if value is None or not value.strip():
        return None
    cleaned = value.strip()
    if not DATE_RE.match(cleaned):
        raise AppError(400, "INVALID_INPUT", f"{field} must be in YYYY-MM-DD format")
    return cleaned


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


def _validated_history_payload(req: AddHistoryRequest) -> Dict[str, Any]:
    condition = _require_non_empty(req.condition, "condition")
    diagnosed_on = _validate_optional_date(req.diagnosed_on, "diagnosed_on")
    if req.status not in ("active", "managed", "resolved"):
        raise AppError(400, "INVALID_INPUT", "status must be 'active', 'managed', or 'resolved'")
    return {
        "condition": condition,
        "diagnosed_on": diagnosed_on,
        "status": req.status,
        "notes": req.notes.strip() if req.notes and req.notes.strip() else None,
    }


def _validated_medication_payload(req: AddMedicationRequest) -> Dict[str, Any]:
    name = _require_non_empty(req.name, "name")
    dose = _require_non_empty(req.dose, "dose")
    frequency = _require_non_empty(req.frequency, "frequency")
    since = _validate_optional_date(req.since, "since")
    return {
        "name": name,
        "dose": dose,
        "frequency": frequency,
        "since": since,
        "instructions": req.instructions.strip() if req.instructions and req.instructions.strip() else None,
    }


@router.post("/{patient_id}/history", status_code=201)
def add_patient_history(
    patient_id: str,
    req: AddHistoryRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    created = StoreRepository.add_medical_history(patient_id, _validated_history_payload(req))
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medical_history_added",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return created


@router.put("/{patient_id}/history/{history_id}")
def update_patient_history(
    patient_id: str,
    history_id: int,
    req: AddHistoryRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    updated = StoreRepository.update_medical_history(patient_id, history_id, _validated_history_payload(req))
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medical_history_updated",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return updated


@router.delete("/{patient_id}/history/{history_id}")
def delete_patient_history(
    patient_id: str,
    history_id: int,
    user: dict = Depends(roles("doctor", "admin")),
):
    StoreRepository.delete_medical_history(patient_id, history_id)
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medical_history_deleted",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return {"deleted": True, "id": history_id}


@router.post("/{patient_id}/medications", status_code=201)
def add_patient_medication(
    patient_id: str,
    req: AddMedicationRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    created = StoreRepository.add_medication(patient_id, _validated_medication_payload(req))
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medication_added",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return created


@router.put("/{patient_id}/medications/{medication_id}")
def update_patient_medication(
    patient_id: str,
    medication_id: int,
    req: AddMedicationRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    updated = StoreRepository.update_medication(patient_id, medication_id, _validated_medication_payload(req))
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medication_updated",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return updated


@router.delete("/{patient_id}/medications/{medication_id}")
def delete_patient_medication(
    patient_id: str,
    medication_id: int,
    user: dict = Depends(roles("doctor", "admin")),
):
    StoreRepository.delete_medication(patient_id, medication_id)
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="medication_deleted",
        workflow_id="patient-record-update",
        entity_type="patient",
        entity_id=patient_id,
    )
    return {"deleted": True, "id": medication_id}


@router.post("/{patient_id}/visits", status_code=201)
def add_patient_visit(
    patient_id: str,
    req: AddVisitRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    reason = _require_non_empty(req.reason, "reason")
    doctor_id = user.get("doctor_id") or (req.doctor_id.strip() if req.doctor_id else "")
    if not doctor_id:
        raise AppError(400, "INVALID_INPUT", "doctor_id is required when recording a visit as admin")

    created = StoreRepository.add_visit(
        patient_id,
        doctor_id,
        {
            "reason": reason,
            "summary_text": req.summary_text.strip() if req.summary_text and req.summary_text.strip() else None,
        },
    )
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="visit_recorded",
        workflow_id="patient-record-update",
        entity_type="visit",
        entity_id=created["visit_id"],
    )
    return created


@router.put("/{patient_id}/visits/{visit_id}")
def update_patient_visit(
    patient_id: str,
    visit_id: str,
    req: AddVisitRequest,
    user: dict = Depends(roles("doctor", "admin")),
):
    reason = _require_non_empty(req.reason, "reason")
    updated = StoreRepository.update_visit(
        patient_id,
        visit_id,
        {
            "reason": reason,
            "summary_text": req.summary_text.strip() if req.summary_text and req.summary_text.strip() else None,
        },
    )
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="visit_updated",
        workflow_id="patient-record-update",
        entity_type="visit",
        entity_id=visit_id,
    )
    return updated


@router.delete("/{patient_id}/visits/{visit_id}")
def delete_patient_visit(
    patient_id: str,
    visit_id: str,
    user: dict = Depends(roles("doctor", "admin")),
):
    StoreRepository.delete_visit(patient_id, visit_id)
    StoreRepository.write_audit(
        actor=user.get("doctor_id") or user["sub"],
        action="visit_deleted",
        workflow_id="patient-record-update",
        entity_type="visit",
        entity_id=visit_id,
    )
    return {"deleted": True, "visit_id": visit_id}
