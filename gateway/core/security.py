"""Request authentication middleware, CSRF verification, and role/service guards.

Important: X-MedAssist-Key NEVER authenticates end-user /api/* requests or satisfies
role/ownership checks. Server-to-server microservice calls must target /internal-svc/*.
"""
from __future__ import annotations

import hmac
import logging
from typing import Any, Dict, Optional

from fastapi import Request
from fastapi.responses import JSONResponse

from core.auth_utils import (
    ACCESS_COOKIE,
    CONSOLE_COOKIE,
    CSRF_COOKIE,
    decode_access_token,
    verify_console_token,
)
from core.errors import AppError
from core.settings import load_settings
from database import reset_active_schema, set_active_schema

logger = logging.getLogger("medassist.security")

PUBLIC_EXACT_PATHS = {
    "/health",
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/refresh",
    "/api/auth/logout",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/specialties",
    "/api/branches",
    "/api/search",
}

CSRF_EXEMPT_PATHS = {
    "/api/auth/login",
    "/api/auth/register",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
}

UNSAFE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}


def get_expected_webhook_key() -> str:
    return load_settings().effective_service_key


def verify_api_key_header(provided_key: str | None) -> bool:
    if not provided_key:
        return False
    expected = get_expected_webhook_key()
    if not expected:
        return False
    return hmac.compare_digest(provided_key.encode("utf-8"), expected.encode("utf-8"))


def _is_public_request(request: Request) -> bool:
    if request.method == "OPTIONS":
        return True
    path = request.url.path
    if path in PUBLIC_EXACT_PATHS:
        return True
    if not load_settings().is_production and path in {"/docs", "/openapi.json", "/redoc"}:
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
    request.state.auth_source = None

    path = request.url.path

    # Internal microservice-to-microservice routes (/internal-svc/*) use service key only
    if path.startswith("/internal-svc/"):
        provided_key = request.headers.get("X-Service-Key") or request.headers.get("X-MedAssist-Key")
        if not verify_api_key_header(provided_key):
            return JSONResponse(
                status_code=401,
                content={"error": "Missing or invalid internal service key", "code": "UNAUTHORIZED"},
            )
        request.state.auth_source = "internal_service"
        return await call_next(request)

    # Extract user JWT from Authorization header first, then HttpOnly cookie
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        token = auth_header[7:].strip()
        claims = decode_access_token(token, expected_type="access")
        if claims:
            request.state.user = claims
            request.state.auth_source = "bearer"
    else:
        cookie_token = request.cookies.get(ACCESS_COOKIE)
        if cookie_token:
            claims = decode_access_token(cookie_token, expected_type="access")
            if claims:
                request.state.user = claims
                request.state.auth_source = "cookie"

    # Double-submit CSRF guard for cookie-authenticated unsafe browser requests
    if (
        request.state.auth_source == "cookie"
        and request.method in UNSAFE_METHODS
        and path not in CSRF_EXEMPT_PATHS
    ):
        csrf_cookie = request.cookies.get(CSRF_COOKIE) or ""
        csrf_header = request.headers.get("X-CSRF-Token") or ""
        if not csrf_cookie or not csrf_header or not hmac.compare_digest(csrf_cookie, csrf_header):
            return JSONResponse(
                status_code=403,
                content={"error": "Missing or invalid CSRF token", "code": "CSRF_FAILED"},
            )

    target_schema = "public"
    claims = request.state.user
    sandbox_requested = (request.headers.get("X-MedAssist-Sandbox") or "").strip() == "1"
    if claims and claims.get("schema") == "sandbox":
        target_schema = "sandbox"
    elif sandbox_requested:
        console_claims = verify_console_token(request.cookies.get(CONSOLE_COOKIE))
        if console_claims and (
            (claims and console_claims.get("sub") == claims.get("sub") and claims.get("role") == "admin")
            or _is_public_request(request)
        ):
            target_schema = "sandbox"
        else:
            logger.warning("Ignored unauthorized X-MedAssist-Sandbox header on %s", path)

    if _is_public_request(request) or request.state.user is not None:
        schema_token = set_active_schema(target_schema)
        try:
            return await call_next(request)
        finally:
            reset_active_schema(schema_token)

    return JSONResponse(
        status_code=401,
        content={"error": "Authentication required", "code": "UNAUTHORIZED"},
    )


def get_request_user(request: Request) -> Optional[Dict[str, Any]]:
    return getattr(request.state, "user", None)


def require_roles(request: Request, *allowed_roles: str) -> Dict[str, Any]:
    """Enforce authenticated JWT user + optional RBAC role allowlist.

    Never allows bare X-MedAssist-Key callers through.
    """
    user = get_request_user(request)
    if user is None:
        raise AppError(401, "UNAUTHORIZED", "Authentication required")
    if allowed_roles and user.get("role") not in allowed_roles:
        raise AppError(403, "FORBIDDEN", "You do not have permission to perform this action")
    return user


def require_internal_service(request: Request) -> None:
    if getattr(request.state, "auth_source", None) != "internal_service":
        provided_key = request.headers.get("X-Service-Key") or request.headers.get("X-MedAssist-Key")
        if not verify_api_key_header(provided_key):
            raise AppError(401, "UNAUTHORIZED", "Internal service authentication required")
