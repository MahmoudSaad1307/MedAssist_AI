from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict
from typing import Optional, Dict, Any
from clients.mazen_client import get_mazen_service_url, record_followup_review
from core.errors import AppError
from core.security import require_roles
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["Approvals (S4)"])


class ApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: str
    entity_id: str
    decision: str
    reviewer_id: Optional[str] = None
    edited_fields: Optional[Dict[str, Any]] = None
    reason: Optional[str] = None


@router.post("/approvals")
def process_approval(request: Request, req: ApprovalRequest):
    entity_type = (req.entity_type or "").strip()
    if entity_type == "education_content":
        claims = require_roles(request, "doctor")
    else:
        claims = require_roles(request, "doctor", "admin")

    # Derive reviewer_id from the verified JWT session when present;
    # only fall back to request body for internal X-MedAssist-Key service calls.
    if claims is not None:
        reviewer_id = claims.get("doctor_id") or claims["sub"]
    else:
        reviewer_id = (req.reviewer_id or "").strip()

    if not entity_type:
        raise AppError(400, "INVALID_INPUT", "entity_type is required")
    if not req.entity_id or not req.entity_id.strip():
        raise AppError(400, "INVALID_INPUT", "entity_id is required")
    if not reviewer_id:
        raise AppError(400, "INVALID_INPUT", "reviewer_id is required")
    if req.decision not in ("approve", "edit", "reject"):
        raise AppError(400, "INVALID_INPUT", "decision must be 'approve', 'edit', or 'reject'")
    if req.decision == "reject" and (not req.reason or not req.reason.strip()):
        raise AppError(400, "INVALID_INPUT", "reason is required when decision is 'reject'")
    if req.decision == "edit" and not req.edited_fields:
        raise AppError(400, "INVALID_INPUT", "edited_fields is required when decision is 'edit'")
    if entity_type == "education_content" and req.decision == "edit":
        allowed_edu = {"title", "text", "caption", "alt_text", "audio_transcript"}
        bad = [k for k in req.edited_fields if k not in allowed_edu]
        if bad or any(not isinstance(v, str) or not v.strip() for v in req.edited_fields.values()):
            raise AppError(
                400,
                "INVALID_INPUT",
                f"edited_fields keys must be non-empty strings from: {', '.join(sorted(allowed_edu))}",
            )

    # A follow-up summary lives in Mazen's service (M13's approval_status). One approval per summary; a rejection
    # doesn't lock it, because M13 has no "rejected": the summary stays a draft there, so the doctor can still edit or
    # approve it, and the earlier rejection stays in the audit log.
    followup_summary = req.entity_type.strip() == "followup_summary" and bool(get_mazen_service_url())
    if followup_summary:
        status = StoreRepository.get_review_status(req.entity_type.strip(), req.entity_id.strip())
        if status == "approved":
            raise AppError(409, "ALREADY_REVIEWED", f"followup_summary '{req.entity_id.strip()}' has already been reviewed")
        if status == "rejected":
            StoreRepository.remove_approval(req.entity_type.strip(), req.entity_id.strip())

    result = StoreRepository.record_approval(
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
        decision=req.decision,
        reviewer_id=reviewer_id,
        edited_fields=req.edited_fields,
        reason=req.reason.strip() if req.reason else None,
    )

    if followup_summary:
        # Recorded first, so a database failure leaves the service untouched. If the service then refuses (unknown
        # check-in, no summary yet, already approved) or can't be reached, the record is removed again: the two never
        # disagree.
        try:
            record_followup_review(req.entity_id.strip(), req.decision, reviewer_id, req.edited_fields)
        except AppError:
            StoreRepository.remove_approval(req.entity_type.strip(), req.entity_id.strip())
            raise

    if entity_type == "education_content" and req.decision == "edit" and req.edited_fields:
        from services import education_service

        education_service.after_review_edit(req.entity_id.strip(), req.edited_fields)

    StoreRepository.write_audit(
        actor=reviewer_id,
        action=f"approval_{req.decision}",
        workflow_id="approvals-service",
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
    )

    return result
