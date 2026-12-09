"""Karim's endpoints: K1 safety check, K2 timeline, S4 review of clinical drafts.

Identity comes from the login token (the same JWT the rest of the gateway uses). A caller that only
has the X-MedAssist-Key (another service, tests) is trusted for the ids it sends, like everywhere else.
"""
from datetime import date
from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict

from core.errors import AppError
from core.security import get_request_user, require_roles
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
    require_roles(request, "doctor", "admin")  # patients cannot trigger or read alerts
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
    return ks.safety_check(req.source_type, req.source_id, req.patient_id, answers)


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

    user = get_request_user(request)
    if user is None:  # service key: trust the body
        patient_id, audience = req.patient_id, req.audience
        if not (patient_id and audience):
            raise AppError(400, "INVALID_INPUT", "Missing or invalid input",
                           ["patient_id and audience are required"])
    elif user.get("role") == "patient":
        patient_id, audience = user.get("patient_id"), "patient"  # always their own, patient view
        if not patient_id or (req.patient_id and req.patient_id != patient_id):
            raise AppError(403, "FORBIDDEN", "You do not have permission to view this timeline")
    elif user.get("role") in ("doctor", "admin"):
        patient_id, audience = req.patient_id, req.audience or "doctor"
        if not patient_id:
            raise AppError(400, "INVALID_INPUT", "Missing or invalid input", ["patient_id is required"])
    else:
        raise AppError(403, "FORBIDDEN", "You do not have permission to perform this action")

    return ks.timeline(patient_id, audience, req.types, req.from_date, req.to_date,
                       req.order, req.limit, req.offset)


class ReviewIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: str
    entity_id: str
    decision: str
    reviewer_id: Optional[str] = None
    edited_fields: Optional[Dict[str, Any]] = None
    reason: Optional[str] = None


@router.post("/approvals-review")
def karim_approvals_review(request: Request, req: ReviewIn):
    user = require_roles(request, "doctor", "admin")
    reviewer_id = req.reviewer_id
    if user is not None and user.get("role") == "doctor":
        reviewer_id = user.get("doctor_id")  # a doctor can only review as themselves
        if not reviewer_id:
            raise AppError(403, "FORBIDDEN", "You do not have permission to perform this action")
    return ks.review(ks.clean_review(req.model_dump(), reviewer_id))
