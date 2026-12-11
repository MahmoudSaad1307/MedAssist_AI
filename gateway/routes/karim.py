"""Karim's endpoints: K1 safety check, K2 timeline, S4 review of clinical drafts.

Every route needs a verified JWT (the gateway security middleware rejects anything else on /api/*).
Identity (patient_id for patients, reviewer for doctors) always comes from the token, never the body.
"""
from datetime import date
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from core.errors import AppError
from core.security import require_roles
from repositories import karim_store as ks

router = APIRouter(prefix="/api", tags=["Safety, Timeline & Review (Karim)"])


class AnswerIn(BaseModel):
    model_config = ConfigDict(extra="ignore")  # callers may send more (input_method, audio_url...)

    question_id: str
    choice: Optional[str] = None
    text: Optional[str] = None


class SafetyCheckIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    source_type: Literal["observation", "symptom_report", "followup"]
    source_id: str
    patient_id: Optional[str] = None
    answers: Optional[List[AnswerIn]] = None


@router.post("/safety-check")
def karim_safety_check(request: Request, req: SafetyCheckIn):
    user = require_roles(request, "doctor", "admin")  # patients cannot trigger or read alerts
    if not req.source_id.strip():
        raise AppError(400, "INVALID_INPUT", "Missing or invalid input", ["source_id is required"])
    if req.source_type == "followup":
        problems = []
        if not (req.patient_id and req.patient_id.strip()):
            problems.append("patient_id is required for followup")
        if not req.answers:
            problems.append("answers must be a non-empty list for followup")
        if problems:
            raise AppError(400, "INVALID_INPUT", "Missing or invalid input", problems)
    answers = [a.model_dump() for a in req.answers] if req.answers else None
    actor = user.get("doctor_id") or user["sub"]
    return ks.safety_check(req.source_type, req.source_id, req.patient_id, answers, actor)


class TimelineIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: Optional[str] = None
    audience: Optional[Literal["patient", "doctor"]] = None
    types: Optional[List[str]] = None
    from_date: Optional[date] = None
    to_date: Optional[date] = None
    order: Literal["asc", "desc"] = "asc"
    limit: int = 100
    offset: int = 0


@router.post("/timeline")
def karim_timeline(request: Request, req: TimelineIn):
    problems = []
    if req.types is not None and (not req.types or any(t not in ks.DOCTOR_TYPES for t in req.types)):
        problems.append("types must be a non-empty list of known event types or null")
    if req.from_date and req.to_date and req.from_date > req.to_date:
        problems.append("from_date must not be after to_date")
    if not 1 <= req.limit <= 500:
        problems.append("limit must be a whole number from 1 to 500")
    if req.offset < 0:
        problems.append("offset must be 0 or more")
    if problems:
        raise AppError(400, "INVALID_INPUT", "Missing or invalid input", problems)

    user = require_roles(request, "patient", "doctor", "admin")
    if user.get("role") == "patient":
        patient_id, audience = user.get("patient_id"), "patient"  # always their own, patient view
        if not patient_id or (req.patient_id and req.patient_id != patient_id):
            raise AppError(403, "FORBIDDEN", "You do not have permission to view this timeline")
    else:  # doctor or admin
        patient_id, audience = req.patient_id, req.audience or "doctor"
        if not patient_id:
            raise AppError(400, "INVALID_INPUT", "Missing or invalid input", ["patient_id is required"])

    return ks.timeline(patient_id, audience, req.types, req.from_date, req.to_date,
                       req.order, req.limit, req.offset)


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: str
    entity_id: str
    decision: str
    reviewer_id: Optional[str] = None  # accepted for older callers but ignored: the JWT decides
    edited_fields: Optional[Dict[str, Any]] = None
    reason: Optional[str] = None


@router.post("/approvals-review")
def karim_approvals_review(request: Request, req: ReviewIn):
    # Clinical drafts are signed off by a doctor (ai_analysis.reviewed_by references doctors), as themselves.
    user = require_roles(request, "doctor")
    reviewer_id = user.get("doctor_id")
    if not reviewer_id:
        raise AppError(403, "FORBIDDEN", "You do not have permission to perform this action")
    return ks.review(ks.clean_review(req.model_dump(), reviewer_id))
