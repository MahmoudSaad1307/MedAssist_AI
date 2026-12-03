"""Mazen's service (M1–M13): the Python service in mazen/ that does the job of his n8n workflows (team decision of
9 November 2026).

With MAZEN_SERVICE_URL set (for example http://mazen-service:8100), M1–M13 go there: POST /<webhook name> with the
contract's webhook body and the X-MedAssist-Key header (MAZEN_SERVICE_KEY, or MEDASSIST_WEBHOOK_KEY when that is
empty). The service answers with the contract's shapes and error codes, passed back unchanged. Without it, M1–M13 go
to n8n as before.
"""

import os
from typing import Any, Dict, Optional

import httpx
from fastapi.responses import JSONResponse

from clients.n8n_client import forward_to_n8n
from core.errors import AppError
from core.security import get_expected_webhook_key


def get_mazen_service_url() -> str:
    return os.getenv("MAZEN_SERVICE_URL", "").strip().rstrip("/")


def _headers() -> Dict[str, str]:
    key = os.getenv("MAZEN_SERVICE_KEY", "").strip() or get_expected_webhook_key()
    return {"X-MedAssist-Key": key, "Content-Type": "application/json"}


def _json_or_text(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return {"raw": resp.text}


async def forward_to_mazen(webhook_path: str, payload: Dict[str, Any]) -> JSONResponse:
    base_url = get_mazen_service_url()
    if not base_url:
        return await forward_to_n8n(webhook_path, payload)
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(f"{base_url}/{webhook_path}", json=payload, headers=_headers())
    except httpx.TimeoutException:
        return JSONResponse(
            status_code=504,
            content={"error": f"Mazen's service timed out on '{webhook_path}'", "code": "TIMEOUT"},
        )
    except httpx.RequestError:
        return JSONResponse(
            status_code=503,
            content={"error": "Mazen's service is unreachable", "code": "AI_UNAVAILABLE"},
        )
    return JSONResponse(status_code=resp.status_code, content=_json_or_text(resp))


def record_followup_review(
    followup_id: str,
    decision: str,
    reviewer_id: str,
    edited_fields: Optional[Dict[str, Any]] = None,
) -> None:
    """S4 for a follow-up summary. The check-ins live in Mazen's service, so M13's approval_status changes there
    (its /followups-approval, not in the contract). Its refusals come back as S4's error codes; a service that can't
    be reached is 503, and nothing is recorded."""
    base_url = get_mazen_service_url()
    if not base_url:
        return
    body = {
        "followup_id": followup_id,
        "reviewer_id": reviewer_id,
        "decision": decision,
        "edited_fields": edited_fields,
    }
    try:
        resp = httpx.post(f"{base_url}/followups-approval", json=body, headers=_headers(), timeout=30.0)
    except httpx.RequestError as exc:
        raise AppError(503, "INTERNAL_ERROR", "Follow-up service unavailable") from exc
    if resp.status_code == 200:
        return
    if resp.status_code == 404:
        raise AppError(404, "ENTITY_NOT_FOUND", f"followup_summary '{followup_id}' not found")
    if resp.status_code == 409:
        raise AppError(409, "ALREADY_REVIEWED", f"followup_summary '{followup_id}' has already been reviewed")
    if resp.status_code == 400:
        data = _json_or_text(resp)
        raise AppError(400, "INVALID_INPUT", data.get("error", "Invalid input"), data.get("details"))
    raise AppError(503, "INTERNAL_ERROR", "Follow-up service unavailable")
