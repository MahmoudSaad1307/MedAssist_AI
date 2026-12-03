from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
import psycopg
from psycopg.types.json import Jsonb

from ..auth import require_key
from ..db import pool
from ..errors import ApiError

router = APIRouter()

ENTITY_TYPES = {"education_content", "followup_summary", "lab_explanation"}
DECISIONS = {"approve", "edit", "reject"}

# Messages raised by the review functions in the database -> contract status + text
DB_ERRORS = {
    "INVALID_INPUT": (400, "Missing or invalid input"),
    "ENTITY_NOT_FOUND": (404, "Entity not found"),
    "ALREADY_REVIEWED": (409, "Already reviewed"),
}


def _is_text(v: object) -> bool:
    return isinstance(v, str) and v.strip() != ""


def _clean(body: object) -> dict:
    if not isinstance(body, dict):
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be a JSON object"])

    errors: list[str] = []
    entity_type = body.get("entity_type")
    decision = body.get("decision")
    edited_fields = body.get("edited_fields")
    reason = body.get("reason")

    if not (isinstance(entity_type, str) and entity_type in ENTITY_TYPES):
        errors.append("entity_type must be education_content, followup_summary, or lab_explanation")
    if not _is_text(body.get("entity_id")):
        errors.append("entity_id is required")
    if not (isinstance(decision, str) and decision in DECISIONS):
        errors.append("decision must be approve, edit, or reject")
    if not _is_text(body.get("reviewer_id")):
        errors.append("reviewer_id is required")

    if decision == "edit":
        if not isinstance(edited_fields, dict) or not edited_fields:
            errors.append("edited_fields must be a non-empty object for edit")
        elif not all(isinstance(v, str) for v in edited_fields.values()):
            errors.append("edited_fields values must be strings")
    elif edited_fields is not None:
        errors.append("edited_fields must be null unless decision is edit")

    if decision == "reject":
        if not _is_text(reason):
            errors.append("reason is required for reject")
    elif reason is not None and not isinstance(reason, str):
        errors.append("reason must be a string or null")

    if errors:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", errors)

    return {
        "entity_type": entity_type,
        "entity_id": body["entity_id"],
        "decision": decision,
        "reviewer_id": body["reviewer_id"],
        "edited_fields": edited_fields if decision == "edit" else None,
        "reason": reason if decision == "reject" else None,
    }


def _apply_review(d: dict) -> dict:
    edited = Jsonb(d["edited_fields"]) if d["edited_fields"] is not None else None
    try:
        with pool.connection() as conn:
            if d["entity_type"] == "lab_explanation":
                row = conn.execute(
                    "SELECT entity_type, entity_id, review_status, reviewed_by, reviewed_at "
                    "FROM apply_lab_review(%s::text, %s::text, %s::text, %s::jsonb, %s::text)",
                    (d["entity_id"], d["decision"], d["reviewer_id"], edited, d["reason"]),
                ).fetchone()
            else:
                row = conn.execute(
                    "SELECT entity_type, entity_id, review_status, reviewed_by, reviewed_at "
                    "FROM apply_review(%s::text, %s::text, %s::text, %s::text, %s::jsonb, %s::text)",
                    (d["entity_type"], d["entity_id"], d["decision"], d["reviewer_id"], edited, d["reason"]),
                ).fetchone()
    except psycopg.errors.RaiseException as e:
        code = e.diag.message_primary
        if code in DB_ERRORS:
            status, message = DB_ERRORS[code]
            raise ApiError(status, code, message)
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")
    except psycopg.Error:
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")

    return {
        "entity_type": row[0],
        "entity_id": row[1],
        "review_status": row[2],
        "reviewed_by": row[3],
        "reviewed_at": row[4].isoformat(timespec="seconds"),  # e.g. 2026-11-04T13:00:00+02:00
    }


@router.post("/approvals-review", dependencies=[Depends(require_key)])
async def approvals_review(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be valid JSON"])

    data = _clean(body)
    return await run_in_threadpool(_apply_review, data)