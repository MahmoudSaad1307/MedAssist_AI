"""Every error has the same shape: {"error": "...", "code": "..."} (api-contract.md 2.4)."""

import logging

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

log = logging.getLogger(__name__)


class AppError(Exception):
    """Raise this anywhere to answer with a contract error, e.g. AppError(409, "SLOT_TAKEN", "Slot already taken").

    Use only codes listed in the contract, and never put health details in the message.
    """

    def __init__(self, status: int, code: str, message: str, details: list[str] | None = None):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message
        self.details = details


def error_response(status: int, code: str, message: str, details: list[str] | None = None) -> JSONResponse:
    body = {"error": message, "code": code}
    if details:
        body["details"] = details
    return JSONResponse(status_code=status, content=body)


def describe_problem(problem: dict) -> str:
    """'date_from: Field required'. Field names and rules only, never the values the patient sent."""
    field = ".".join(str(part) for part in problem["loc"][1:]) or "body"
    return f"{field}: {problem['msg']}"


def add_error_handlers(app: FastAPI) -> None:
    @app.exception_handler(AppError)
    def handle_app_error(request: Request, error: AppError) -> JSONResponse:
        return error_response(error.status, error.code, error.message, error.details)

    @app.exception_handler(RequestValidationError)
    def handle_bad_input(request: Request, error: RequestValidationError) -> JSONResponse:
        # FastAPI would answer 422 here; the contract wants 400 INVALID_INPUT.
        details = [describe_problem(problem) for problem in error.errors()]
        return error_response(400, "INVALID_INPUT", "Invalid input", details)

    @app.exception_handler(Exception)
    def handle_crash(request: Request, error: Exception) -> JSONResponse:
        log.exception("Unexpected failure on %s", request.url.path)
        return error_response(500, "INTERNAL_ERROR", "Unexpected failure")
