from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict, field_validator
from typing import Optional
from core.deps import roles
from core.errors import AppError
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["Audit (S5)"])


class AuditRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    actor: str
    action: str
    workflow_id: str
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    model: Optional[str] = None
    prompt_version: Optional[str] = None

    @field_validator("actor", "action", "workflow_id")
    @classmethod
    def check_not_empty(cls, v: str, info) -> str:
        if not v or not v.strip():
            raise ValueError(f"{info.field_name} cannot be empty")
        return v.strip()


@router.post("/audit")
def create_audit_record(req: AuditRequest, _user: dict = Depends(roles("admin"))):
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
