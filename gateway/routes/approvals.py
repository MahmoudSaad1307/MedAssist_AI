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
    claims = require_roles(request, "doctor", "admin")

    # Derive reviewer_id from the verified JWT session when present;
    # only fall back to request body for internal X-MedAssist-Key service calls.
    if claims is not None:
        reviewer_id = claims.get("doctor_id") or claims["sub"]
    else:
        reviewer_id = (req.reviewer_id or "").strip()

    if not req.entity_type or not req.entity_type.strip():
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

    # A follow-up summary lives in Mazen's service (M13's approval_status), so the decision is applied there first:
    # a refusal (unknown check-in, no summary yet, already approved) then leaves no approval record behind. One
    # decision per item, as for every entity: an earlier one is ALREADY_REVIEWED before the service is asked.
    if req.entity_type.strip() == "followup_summary" and get_mazen_service_url():
        if StoreRepository.has_approval(req.entity_type.strip(), req.entity_id.strip()):
            raise AppError(409, "ALREADY_REVIEWED", f"followup_summary '{req.entity_id.strip()}' has already been reviewed")
        record_followup_review(req.entity_id.strip(), req.decision, reviewer_id, req.edited_fields)

    result = StoreRepository.record_approval(
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
        decision=req.decision,
        reviewer_id=reviewer_id,
        edited_fields=req.edited_fields,
        reason=req.reason.strip() if req.reason else None,
    )

    StoreRepository.write_audit(
        actor=reviewer_id,
        action=f"approval_{req.decision}",
        workflow_id="approvals-service",
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
    )

    return result
