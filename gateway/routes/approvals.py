from fastapi import APIRouter
from pydantic import BaseModel, ConfigDict
from typing import Optional, Dict, Any
from core.errors import AppError
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["Approvals (S4)"])


class ApprovalRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entity_type: str
    entity_id: str
    decision: str
    reviewer_id: str
    edited_fields: Optional[Dict[str, Any]] = None
    reason: Optional[str] = None


@router.post("/approvals")
def process_approval(req: ApprovalRequest):
    if not req.entity_type or not req.entity_type.strip():
        raise AppError(400, "INVALID_INPUT", "entity_type is required")
    if not req.entity_id or not req.entity_id.strip():
        raise AppError(400, "INVALID_INPUT", "entity_id is required")
    if not req.reviewer_id or not req.reviewer_id.strip():
        raise AppError(400, "INVALID_INPUT", "reviewer_id is required")
    if req.decision not in ("approve", "edit", "reject"):
        raise AppError(400, "INVALID_INPUT", "decision must be 'approve', 'edit', or 'reject'")
    if req.decision == "reject" and (not req.reason or not req.reason.strip()):
        raise AppError(400, "INVALID_INPUT", "reason is required when decision is 'reject'")
    if req.decision == "edit" and not req.edited_fields:
        raise AppError(400, "INVALID_INPUT", "edited_fields is required when decision is 'edit'")

    result = StoreRepository.record_approval(
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
        decision=req.decision,
        reviewer_id=req.reviewer_id.strip(),
        edited_fields=req.edited_fields,
        reason=req.reason.strip() if req.reason else None,
    )

    StoreRepository.write_audit(
        actor=req.reviewer_id.strip(),
        action=f"approval_{req.decision}",
        workflow_id="approvals-service",
        entity_type=req.entity_type.strip(),
        entity_id=req.entity_id.strip(),
    )

    return result
