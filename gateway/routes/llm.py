from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict
from typing import Optional, Dict, Any
from core.deps import roles
from core.errors import AppError
from core.ratelimit import limiter
from clients.ollama_client import generate_llm_completion
from repositories.store import StoreRepository

router = APIRouter(prefix="/api", tags=["LLM (S2)"])


class LLMRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    workflow_id: str
    prompt_version: str
    system_prompt: str
    user_prompt: str
    response_schema: Optional[Dict[str, Any]] = None
    temperature: Optional[float] = 0.2


@router.post("/llm")
@limiter.limit("30/minute")
async def call_llm(request: Request, req: LLMRequest, _user: dict = Depends(roles("doctor", "admin"))):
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

    # Contract 5.2: Every /api/llm call is logged in the audit log automatically (IDs only, never PHI)
    StoreRepository.write_audit(
        actor="gateway_llm",
        action="llm_call",
        workflow_id=req.workflow_id.strip(),
        entity_type="llm_prompt",
        entity_id=req.prompt_version.strip(),
        model=result["model"],
        prompt_version=result["prompt_version"],
    )

    return result
