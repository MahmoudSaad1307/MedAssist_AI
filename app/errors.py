"""One error shape for every endpoint (contract Part 2.4):

    { "error": "short sentence", "code": "FIXED_CODE", "details": [ ... ] }   # details optional

Never put health information (drug names, diagnoses, lab values) in an error message.
"""
from __future__ import annotations

import logging
from typing import Any

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

log = logging.getLogger("medassist.errors")


class ApiError(Exception):
    """Raise this anywhere in a service to return a contract error."""

    def __init__(self, status: int, code: str, message: str, details: list[str] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details

    def to_body(self) -> dict[str, Any]:
        body: dict[str, Any] = {"error": self.message, "code": self.code}
        if self.details:
            body["details"] = self.details
        return body


# Convenience constructors -------------------------------------------------
def invalid_input(message: str = "Invalid input", details: list[str] | None = None) -> ApiError:
    return ApiError(400, "INVALID_INPUT", message, details)


def not_found(code: str, message: str) -> ApiError:
    return ApiError(404, code, message)


def conflict(code: str, message: str) -> ApiError:
    return ApiError(409, code, message)


def ai_unavailable(message: str = "AI service is unavailable") -> ApiError:
    return ApiError(503, "AI_UNAVAILABLE", message)


def ai_invalid_output(message: str = "AI answer did not match the required format") -> ApiError:
    return ApiError(502, "AI_INVALID_OUTPUT", message)


def internal_error(message: str = "Unexpected server error") -> ApiError:
    return ApiError(500, "INTERNAL_ERROR", message)


_HTTP_CODE_NAMES = {
    401: "UNAUTHORIZED",
    403: "FORBIDDEN",
    404: "NOT_FOUND",
    405: "METHOD_NOT_ALLOWED",
}


def install_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(ApiError)
    async def _api_error(request: Request, exc: ApiError):
        if exc.status >= 500:
            log.warning("%s %s -> %s %s: %s", request.method, request.url.path, exc.status, exc.code, exc.message)
        return JSONResponse(status_code=exc.status, content=exc.to_body())

    @app.exception_handler(RequestValidationError)
    async def _validation_error(request: Request, exc: RequestValidationError):
        # Only field location + message. Never echo the submitted values (privacy).
        details = []
        for err in exc.errors():
            loc = ".".join(str(p) for p in err.get("loc", []) if p not in ("body", "query", "path"))
            details.append(f"{loc or 'body'}: {err.get('msg', 'invalid value')}")
        return JSONResponse(
            status_code=400,
            content={"error": "Invalid input", "code": "INVALID_INPUT", "details": details},
        )

    @app.exception_handler(StarletteHTTPException)
    async def _http_error(request: Request, exc: StarletteHTTPException):
        code = _HTTP_CODE_NAMES.get(exc.status_code, "INTERNAL_ERROR" if exc.status_code >= 500 else "INVALID_INPUT")
        message = exc.detail if isinstance(exc.detail, str) else "Request failed"
        return JSONResponse(status_code=exc.status_code, content={"error": message, "code": code})

    @app.exception_handler(Exception)
    async def _unexpected(request: Request, exc: Exception):
        log.exception("Unhandled error on %s %s", request.method, request.url.path)
        return JSONResponse(status_code=500, content={"error": "Unexpected server error", "code": "INTERNAL_ERROR"})
