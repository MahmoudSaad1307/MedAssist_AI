from typing import Any, Dict, List, Optional
from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict
from core.errors import AppError
from core.ownership import require_patient_access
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
    confirmed_text: str
    symptoms: List[Dict[str, Any]]
    vitals: Optional[Dict[str, float]] = None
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
    reason: Optional[str] = None


class UpdateRuleRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    threshold: float
    is_active: bool


def _evaluate_safety_rules(text: str, vitals: Dict[str, float]) -> Dict[str, Any]:
    rules = ClinicRepository.list_rules()
    fired_rules = []
    highest_priority = "routine"

    def _raise(prio: str):
        nonlocal highest_priority
        order = {"routine": 0, "elevated": 1, "urgent": 2}
        if order.get(prio, 0) > order.get(highest_priority, 0):
            highest_priority = prio

    for rule in rules:
        if not rule.get("is_active"):
            continue
        param = rule["parameter"]
        if param in vitals:
            val = float(vitals[param])
            thresh = float(rule["threshold"])
            op = rule["operator"]
            triggered = (
                (op == "lt" and val < thresh)
                or (op == "lte" and val <= thresh)
                or (op == "gt" and val > thresh)
                or (op == "gte" and val >= thresh)
            )
            if triggered:
                fired_rules.append(rule["rule_name_ar"])
                _raise(rule["priority"])

    lower_text = text.lower()
    urgent_keywords = ["ألم شديد بالصدر", "ضيق تنفس", "إغماء", "chest pain", "shortness of breath"]
    elevated_keywords = ["حمى", "دوار", "خفقان", "fever", "dizzy"]
    if any(k in lower_text for k in urgent_keywords):
        fired_rules.append("تصنيف الأعراض: مؤشر خطورة عاجل")
        _raise("urgent")
    elif any(k in lower_text for k in elevated_keywords):
        fired_rules.append("تصنيف الأعراض: مؤشر متابعة مرتفع")
        _raise("elevated")

    return {
        "priority": highest_priority,
        "fired_rules": fired_rules,
        "label_ar": "تنبيه مولد بالذكاء الاصطناعي يتطلب مراجعة الطبيب" if highest_priority != "routine" else "حالة روتينية",
        "requires_clinician_review": highest_priority != "routine",
    }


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
    safety = _evaluate_safety_rules(req.confirmed_text, req.vitals or {})

    patient_name = req.patient_id
    try:
        patient_name = StoreRepository.get_patient(req.patient_id).get("full_name") or req.patient_id
    except AppError:
        pass

    if safety["priority"] in ("elevated", "urgent"):
        ClinicRepository.add_alert(
            {
                "source": "symptom-intake",
                "patient_id": req.patient_id,
                "patient_name": patient_name,
                "doctor_id": user.get("doctor_id") if user.get("role") == "doctor" else None,
                "priority": safety["priority"],
                "reason_ar": f"{safety['label_ar']}: {req.confirmed_text[:100]}",
                "reason_en": "AI-generated flag, clinician review required",
            }
        )

    review_item = ClinicRepository.add_review_item(
        {
            "entity_type": "symptom_report",
            "entity_id": f"sym_{req.patient_id}",
            "patient_id": req.patient_id,
            "patient_name": patient_name,
            "title_ar": "تقرير أعراض المريض (بانتظار مراجعة الطبيب)",
            "preview_ar": req.confirmed_text,
            "source_label_ar": "بلاغ المريض",
        }
    )

    clinical_ai.persist_ai_analysis_draft(
        analysis_id=review_item["item_id"],
        patient_id=req.patient_id,
        visit_id=req.visit_id,
        doctor_id=user.get("doctor_id") if user.get("role") == "doctor" else None,
        kind="symptom_report",
        language=req.language,
        raw_text=req.confirmed_text,
        result={"symptoms": req.symptoms, "safety": safety},
        flagged=safety["priority"] in ("elevated", "urgent"),
        prompt_version="symptoms_extract_v1",
    )

    StoreRepository.write_audit(
        actor=user["sub"],
        action="symptom_report_confirmed",
        workflow_id="symptom-intake",
        entity_type="symptom_report",
        entity_id=review_item["item_id"],
    )

    return {"status": "draft_saved", "safety": safety, "review_item_id": review_item["item_id"]}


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
    return _evaluate_safety_rules(req.text, req.vitals)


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
    res = ClinicRepository.decide_review_item(item_id, req.decision, reviewer, req.edited_text)
    StoreRepository.write_audit(
        actor=reviewer,
        action=f"review_queue_{req.decision}",
        workflow_id="human-approval",
        entity_type=res["entity_type"],
        entity_id=res["entity_id"],
    )
    return res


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
