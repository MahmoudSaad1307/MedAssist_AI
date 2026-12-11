from typing import Any, Dict, List, Optional
from uuid import UUID
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, FiniteFloat
from core.errors import AppError
from core.ownership import require_patient_access
from core.safety_engine import evaluate_intake_safety
from core.security import require_roles
from core.time import now_cairo_iso
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository
from services import clinical_ai

router = APIRouter(prefix="/api", tags=["Clinical Safety, Symptoms, Notes & Timeline"])


class SymptomExtractRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    patient_id: str
    text: str
    language: str = "ar"
    visit_id: Optional[str] = None


class SymptomConfirmRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    patient_id: str
    submission_id: Optional[UUID] = None
    confirmed_text: str
    symptoms: List[Dict[str, Any]]
    vitals: Optional[Dict[str, FiniteFloat]] = None
    visit_id: Optional[str] = None
    language: str = "ar"


class NoteGenerateRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    patient_id: str
    raw_notes: Optional[str] = None
    rough_notes: Optional[str] = None
    language: str = "ar"
    visit_id: Optional[str] = None
    doctor_id: Optional[str] = None


class MissingInfoRequest(BaseModel):
    model_config = ConfigDict(extra="ignore")

    patient_id: str
    text: str
    language: str = "ar"
    visit_id: Optional[str] = None


class SafetyCheckRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str
    text: str = ""
    vitals: Dict[str, float] = {}


class ReviewDecisionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    decision: str
    edited_text: Optional[str] = None
    edited_fields: Optional[Dict[str, str]] = None
    reason: Optional[str] = None


class UpdateRuleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    threshold: float
    is_active: bool


@router.post("/symptoms/extract")
async def extract_symptoms(request: Request, req: SymptomExtractRequest):
    require_patient_access(request, req.patient_id)
    return await clinical_ai.extract_symptoms(
        patient_id=req.patient_id,
        text=req.text,
        language=req.language,
        visit_id=req.visit_id,
    )


@router.post("/symptoms/confirm", status_code=201)
async def confirm_symptoms(request: Request, req: SymptomConfirmRequest):
    user = require_patient_access(request, req.patient_id)
    patient_name = StoreRepository.get_patient(req.patient_id).get("full_name") or req.patient_id
    return ClinicRepository.confirm_symptom_report(
        {
            "patient_id": req.patient_id,
            "patient_name": patient_name,
            "title_ar": "تقرير أعراض المريض (بانتظار مراجعة الطبيب)",
            "preview_ar": req.confirmed_text,
            "source_label_ar": "بلاغ المريض",
        },
        {
            "visit_id": req.visit_id,
            "doctor_id": user.get("doctor_id") if user.get("role") == "doctor" else None,
            "language": req.language if req.language in ("ar", "en") else "ar",
            "result": {"confirmed_symptoms": req.symptoms, "vitals": req.vitals or {}},
        },
        actor=user["sub"],
        submission_id=req.submission_id,
    )


@router.post("/notes/generate")
async def generate_clinical_note(request: Request, req: NoteGenerateRequest):
    user = require_roles(request, "doctor", "admin")
    notes_text = (req.raw_notes or req.rough_notes or "").strip()
    doctor_id = user.get("doctor_id") or user["sub"]
    return await clinical_ai.generate_clinical_note(
        patient_id=req.patient_id,
        raw_notes=notes_text,
        language=req.language,
        visit_id=req.visit_id,
        doctor_id=doctor_id,
    )


@router.post("/missing-info")
async def detect_missing_info(request: Request, req: MissingInfoRequest):
    require_patient_access(request, req.patient_id)
    return await clinical_ai.detect_missing_info(
        patient_id=req.patient_id,
        text=req.text,
        language=req.language,
        visit_id=req.visit_id,
    )


@router.post("/safety/check")
def safety_check(request: Request, req: SafetyCheckRequest):
    require_patient_access(request, req.patient_id)
    return evaluate_intake_safety(ClinicRepository.list_rules(), req.text, req.vitals)


@router.get("/alerts")
def list_alerts(request: Request, status: Optional[str] = None):
    require_roles(request, "doctor", "admin")
    return {"alerts": ClinicRepository.list_alerts(status=status)}


@router.post("/alerts/{alert_id}/resolve")
def resolve_alert(alert_id: str, request: Request):
    user = require_roles(request, "doctor", "admin")
    reviewer = user.get("doctor_id") or user["sub"]
    updated = ClinicRepository.resolve_alert(alert_id, "resolved", reviewer)
    StoreRepository.write_audit(
        actor=reviewer,
        action="alert_resolved",
        workflow_id="safety-flag-detection",
        entity_type="alert",
        entity_id=alert_id,
    )
    return updated


@router.get("/rules")
def list_rules(request: Request):
    require_roles(request, "doctor", "admin")
    return {"rules": ClinicRepository.list_rules()}


@router.put("/rules/{rule_id}")
def update_rule(rule_id: str, request: Request, req: UpdateRuleRequest):
    user = require_roles(request, "doctor", "admin")
    reviewer = user["sub"]
    updated = ClinicRepository.update_rule(rule_id, req.threshold, req.is_active, reviewer)
    StoreRepository.write_audit(
        actor=reviewer,
        action="safety_rule_updated",
        workflow_id="rules-config",
        entity_type="rule",
        entity_id=rule_id,
    )
    return updated


@router.get("/review-queue")
def list_review_queue(request: Request, status: Optional[str] = None):
    require_roles(request, "doctor")
    return {"items": ClinicRepository.list_review_queue(status=status)}


@router.post("/review-queue/{item_id}/decision")
def decide_review_item(item_id: str, request: Request, req: ReviewDecisionRequest):
    user = require_roles(request, "doctor")
    if req.decision not in ("approve", "edit", "reject"):
        raise AppError(400, "INVALID_INPUT", "decision must be approve, edit, or reject")
    if req.decision == "reject" and not (req.reason and req.reason.strip()):
        raise AppError(400, "INVALID_INPUT", "reason is required when rejecting")

    reviewer = user.get("doctor_id") or user["sub"]
    return ClinicRepository.decide_review_item(
        item_id, req.decision, reviewer, req.edited_text, reason=req.reason,
        doctor_id=user.get("doctor_id"), edited_fields=req.edited_fields,
    )


@router.get("/patients/{patient_id}/timeline")
def get_patient_timeline(patient_id: str, request: Request, event_type: Optional[str] = None):
    user = require_patient_access(request, patient_id)
    role = user["role"]
    patient = StoreRepository.get_patient(patient_id)

    events: List[Dict[str, Any]] = []
    for v in patient.get("visits", []):
        events.append(
            {
                "event_id": v.get("visit_id", "visit"),
                "type": "visit",
                "title_ar": v.get("reason") or "زيارة عيادة",
                "summary_ar": v.get("summary_text") or "",
                "status": v.get("approval_status", "approved"),
                "timestamp": v.get("visited_at") or now_cairo_iso(),
            }
        )
    for obs in ClinicRepository.list_observations(patient_id):
        events.append(
            {
                "event_id": obs["observation_id"],
                "type": "lab",
                "title_ar": f"{obs['test_name']}: {obs['value']} {obs['unit']}",
                "summary_ar": f"النطاق المرجعي: {obs['ref_min']} – {obs['ref_max']} {obs['unit']}",
                "status": "approved",
                "flag": obs["flag"],
                "timestamp": obs["observed_at"],
            }
        )
    for med in patient.get("medications", []):
        events.append(
            {
                "event_id": f"med_{med['name']}",
                "type": "medication",
                "title_ar": f"دواء: {med['name']} ({med['dose']})",
                "summary_ar": med.get("instructions") or med.get("frequency", ""),
                "status": "approved",
                "timestamp": f"{med.get('since', '2026-01-01')}T09:00:00+02:00",
            }
        )

    # SDD §7.4: Patient view excludes internal alert and audit details
    if role in ("doctor", "admin"):
        for alt in ClinicRepository.list_alerts():
            if alt["patient_id"] == patient_id:
                events.append(
                    {
                        "event_id": alt["alert_id"],
                        "type": "alert",
                        "title_ar": f"تنبيه سريري ({alt['priority']})",
                        "summary_ar": alt["reason_ar"],
                        "status": alt["status"],
                        "timestamp": alt["created_at"],
                    }
                )

    if event_type and event_type != "all":
        events = [e for e in events if e["type"] == event_type]

    events.sort(key=lambda e: e["timestamp"], reverse=True)
    return {"patient_id": patient_id, "events": events}
