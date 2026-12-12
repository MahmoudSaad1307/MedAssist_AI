"""Internal service-to-service endpoints for trusted backend services (e.g., Mazen).

Protected exclusively by the internal service key via require_internal_service.
Never accessible with user credentials or exposed through the public frontend proxy.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends
from pydantic import BaseModel
from typing import Optional

from clients.ollama_client import generate_llm_completion
from clients.tts_engine import synthesize_speech
from core.errors import AppError
from core.security import require_internal_service
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository
from routes.audit import AuditRequest
from routes.llm import LLMRequest
from routes.tts import TTSRequest

router = APIRouter(
    prefix="/internal-svc",
    tags=["Internal Service-to-Service"],
    include_in_schema=False,
    dependencies=[Depends(require_internal_service)],
)


@router.post("/llm")
async def internal_llm(req: LLMRequest):
    temp = 0.2 if req.temperature is None else float(req.temperature)
    if temp < 0.0 or temp > 1.0:
        raise AppError(400, "INVALID_INPUT", "temperature must be between 0.0 and 1.0")

    result = await generate_llm_completion(
        workflow_id=req.workflow_id.strip(),
        prompt_version=req.prompt_version.strip(),
        system_prompt=req.system_prompt.strip(),
        user_prompt=req.user_prompt.strip(),
        response_schema=req.response_schema,
        temperature=temp,
    )
    StoreRepository.write_audit(
        actor="mazen_llm",
        action="llm_call",
        workflow_id=req.workflow_id.strip(),
        entity_type="llm_prompt",
        entity_id=req.prompt_version.strip(),
        model=result["model"],
        prompt_version=result["prompt_version"],
    )
    return result


@router.post("/tts")
def internal_tts(req: TTSRequest):
    return synthesize_speech(
        text=req.text,
        language=req.language,
        voice=req.voice,
        speed=req.speed,
    )


@router.post("/audit")
def internal_audit(req: AuditRequest):
    audit_id = StoreRepository.write_audit(
        actor=req.actor,
        action=req.action,
        workflow_id=req.workflow_id,
        entity_type=req.entity_type,
        entity_id=req.entity_id,
        model=req.model,
        prompt_version=req.prompt_version,
    )
    return {"audit_id": audit_id}


class InternalAlertRequest(BaseModel):
    patient_id: str
    doctor_id: Optional[str] = None
    followup_id: Optional[str] = None
    source: str = "followup_checkin"
    priority: str = "urgent"
    reason_ar: str = ""
    reason_en: Optional[str] = None


@router.post("/alerts")
def internal_create_alert(req: InternalAlertRequest):
    reason_en = (req.reason_en or "").strip() or "Follow-up check-in requires clinician review"
    reason_ar = req.reason_ar.strip() or f"تنبيه متابعة المريض: {reason_en}"
    priority = req.priority if req.priority in ("routine", "elevated", "urgent") else "urgent"
    alert = ClinicRepository.add_alert(
        {
            "source": req.source or "followup_checkin",
            "patient_id": req.patient_id,
            "doctor_id": req.doctor_id,
            "priority": priority,
            "reason_ar": reason_ar,
            "reason_en": reason_en,
        }
    )
    return alert


@router.get("/patients/{patient_id}")
def internal_get_patient(patient_id: str):
    return StoreRepository.get_patient(patient_id)


@router.post("/run-daily-briefings")
async def internal_run_daily_briefings():
    """Cron/webhook entrypoint to generate missing today's briefings for active doctors."""
    from worker import run_daily_briefings

    generated = await run_daily_briefings()
    return {"generated": generated}
