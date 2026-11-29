import os
from typing import Any, Dict
from fastapi.responses import JSONResponse
import httpx
from core.security import get_expected_webhook_key


def get_n8n_base_url() -> str:
    return os.getenv("N8N_BASE_URL", "").strip().rstrip("/")


def should_proxy_to_n8n() -> bool:
    """
    Use n8n webhooks when an explicit N8N_BASE_URL is configured and we are not
    running in local-only test mode (MEDASSIST_AI_MODE=local), or when
    MEDASSIST_CLINICAL_MODE=n8n is explicitly set.
    """
    explicit = os.getenv("MEDASSIST_CLINICAL_MODE", "").strip().lower()
    if explicit == "local":
        return False
    if explicit == "n8n":
        return bool(get_n8n_base_url())
    if os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower() == "local":
        return False
    return bool(get_n8n_base_url())


async def forward_to_n8n(webhook_path: str, payload: Dict[str, Any]) -> JSONResponse:
    base_url = get_n8n_base_url() or "http://n8n:5678"
    url = f"{base_url}/webhook/{webhook_path}"
    webhook_key = get_expected_webhook_key()
    try:
        async with httpx.AsyncClient(timeout=60.0) as client:
            resp = await client.post(
                url,
                json=payload,
                headers={"X-MedAssist-Key": webhook_key, "Content-Type": "application/json"},
            )
            try:
                content = resp.json()
            except Exception:
                content = {"raw": resp.text}
            return JSONResponse(status_code=resp.status_code, content=content)
    except httpx.TimeoutException:
        return JSONResponse(
            status_code=504,
            content={"error": f"n8n webhook '{webhook_path}' timed out", "code": "TIMEOUT"},
        )
    except httpx.RequestError:
        return JSONResponse(
            status_code=503,
            content={"error": f"n8n webhook '{webhook_path}' is unreachable", "code": "AI_UNAVAILABLE"},
        )
    except Exception as exc:
        return JSONResponse(
            status_code=500,
            content={"error": f"Gateway proxy error: {str(exc)}", "code": "INTERNAL_ERROR"},
        )
