import hmac
import os
from typing import Any, Dict, Optional
from fastapi import Request
from fastapi.responses import JSONResponse
from core.auth_utils import decode_access_token
from core.errors import AppError


PUBLIC_EXACT_PATHS = {
    "/health",
    "/docs",
    "/openapi.json",
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/forgot-password",
    "/api/specialties",
    "/api/branches",
    "/api/search",
}


def get_expected_webhook_key() -> str:
    return os.getenv("MEDASSIST_WEBHOOK_KEY", "dev_local_gateway_key_secret_123")


def verify_api_key_header(provided_key: str | None) -> bool:
    if not provided_key:
        return False
    expected = get_expected_webhook_key()
    return hmac.compare_digest(provided_key.encode("utf-8"), expected.encode("utf-8"))


def _is_public_request(request: Request) -> bool:
    if request.method == "OPTIONS":
        return True
    path = request.url.path
    if path in PUBLIC_EXACT_PATHS or path.startswith("/audio/"):
        return True
    if request.method == "GET" and (
        path == "/api/doctors"
        or path.startswith("/api/doctors/")
        or path == "/api/education"
        or (path.startswith("/api/education/") and path != "/api/education/pending")
        or path.startswith("/api/knowledge/media/")
    ):
        return True
    return False


async def api_key_middleware(request: Request, call_next):
    request.state.user = None

    # Extract JWT user if Authorization header is present (even on public routes)
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        claims = decode_access_token(token)
        if claims:
            request.state.user = claims

    if _is_public_request(request):
        return await call_next(request)

    # Protected routes accept either a valid Bearer JWT or X-MedAssist-Key
    if request.state.user is not None:
        return await call_next(request)

    provided_key = request.headers.get("X-MedAssist-Key")
    if verify_api_key_header(provided_key):
        return await call_next(request)

    return JSONResponse(
        status_code=401,
        content={"error": "Missing or invalid authentication credentials", "code": "UNAUTHORIZED"},
    )


def get_request_user(request: Request) -> Optional[Dict[str, Any]]:
    return getattr(request.state, "user", None)


def require_roles(request: Request, *allowed_roles: str) -> Optional[Dict[str, Any]]:
    """
    Enforces RBAC when a JWT user is attached.
    If authenticated solely via X-MedAssist-Key (internal service/test), allows service access.
    """
    user = get_request_user(request)
    if user is None:
        if verify_api_key_header(request.headers.get("X-MedAssist-Key")):
            return None
        raise AppError(401, "UNAUTHORIZED", "Authentication required")
    if allowed_roles and user.get("role") not in allowed_roles:
        raise AppError(403, "FORBIDDEN", "You do not have permission to perform this action")
    return user
