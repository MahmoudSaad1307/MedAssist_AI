import logging
from typing import Optional, List
from fastapi import FastAPI, Request, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

logger = logging.getLogger("medassist.errors")


class AppError(Exception):
    """Contract-compliant application error (Section 2.4)."""

    def __init__(
        self,
        status_code: int,
        code: str,
        error: str,
        details: Optional[List[str]] = None,
    ):
        super().__init__(error)
        self.status_code = status_code
        self.code = code
        self.error = error
        self.details = details

    def to_dict(self) -> dict:
        payload: dict = {"error": self.error, "code": self.code}
        if self.details:
            payload["details"] = self.details
        return payload


def register_exception_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError):
        if exc.status_code >= 500:
            print(f"[gateway] {request.method} {request.url.path} -> {exc.status_code} {exc.code}: {exc.error}", flush=True)
        return JSONResponse(status_code=exc.status_code, content=exc.to_dict())

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        details = []
        for err in exc.errors():
            loc = ".".join(str(part) for part in err.get("loc", []) if part != "body")
            msg = err.get("msg", "invalid value")
            details.append(f"{loc}: {msg}" if loc else msg)
        return JSONResponse(
            status_code=400,
            content={
                "error": details[0] if details else "Invalid input payload",
                "code": "INVALID_INPUT",
                "details": details,
            },
        )

    @app.exception_handler(HTTPException)
    async def http_exception_handler(request: Request, exc: HTTPException):
        if isinstance(exc.detail, dict) and "error" in exc.detail and "code" in exc.detail:
            return JSONResponse(status_code=exc.status_code, content=exc.detail)
        return JSONResponse(
            status_code=exc.status_code,
            content={"error": str(exc.detail), "code": "INTERNAL_ERROR"},
        )

    @app.exception_handler(Exception)
    async def unhandled_exception_handler(request: Request, exc: Exception):
        # Never leak stack traces or PHI in error responses (Rule 2.4 & 2.7),
        # while still recording the failure for server operators.
        logger.exception("Unhandled error on %s %s (%s)", request.method, request.url.path, exc.__class__.__name__)
        return JSONResponse(
            status_code=500,
            content={"error": "An unexpected internal error occurred", "code": "INTERNAL_ERROR"},
        )

