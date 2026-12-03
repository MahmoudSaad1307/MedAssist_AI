import psycopg
from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool

from ..auth import require_key
from ..db import pool
from ..errors import ApiError

router = APIRouter()

OPTIONAL_FIELDS = ["workflow_id", "entity_type", "entity_id", "model", "prompt_version"]

# Which table holds the patient for an audited entity (fixed list, never user input)
PATIENT_LOOKUP = {
    "followup": ("followups", "followup_id"),
    "alert": ("alerts", "alert_id"),
    "appointment": ("appointments", "appointment_id"),
    "visit": ("visits", "visit_id"),
    "observation": ("observations", "observation_id"),
    "medication": ("medications", "medication_id"),
    "reminder": ("reminders", "reminder_id"),
    "lab_explanation": ("lab_explanations", "explanation_id"),
}


def _clean(body: object) -> dict:
    """Check the input. Returns clean values, or raises 400 INVALID_INPUT."""
    if not isinstance(body, dict):
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be a JSON object"])

    errors: list[str] = []

    def is_text(v: object) -> bool:
        return isinstance(v, str) and v.strip() != ""

    if not is_text(body.get("actor")):
        errors.append("actor is required")
    if not is_text(body.get("action")):
        errors.append("action is required")
    for key in OPTIONAL_FIELDS:
        v = body.get(key)
        if v is not None and not isinstance(v, str):
            errors.append(f"{key} must be a string or null")
    if errors:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", errors)

    clean = {"actor": body["actor"], "action": body["action"]}
    for key in OPTIONAL_FIELDS:
        v = body.get(key)
        clean[key] = v if (isinstance(v, str) and v != "") else None
    return clean


def _write_audit(d: dict) -> str:
    try:
        with pool.connection() as conn:
            patient_id = None
            lookup = PATIENT_LOOKUP.get(d["entity_type"])
            if lookup and d["entity_id"]:
                table, column = lookup
                row = conn.execute(
                    f"SELECT patient_id FROM {table} WHERE {column} = %s", (d["entity_id"],)
                ).fetchone()
                patient_id = row[0] if row else None

            row = conn.execute(
                "SELECT log_audit(%s::text, %s::text, %s::text, %s::text, %s::text, "
                "%s::text, %s::text, %s::text)",
                (d["actor"], d["action"], d["workflow_id"], d["entity_type"],
                 d["entity_id"], d["model"], d["prompt_version"], patient_id),
            ).fetchone()
            return row[0]
    except psycopg.errors.RaiseException as e:
        if e.diag.message_primary == "INVALID_INPUT":
            raise ApiError(400, "INVALID_INPUT", "Missing or invalid input")
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")
    except psycopg.Error:
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")


@router.post("/audit-log", dependencies=[Depends(require_key)])
async def audit_log(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be valid JSON"])

    data = _clean(body)
    audit_id = await run_in_threadpool(_write_audit, data)
    return {"audit_id": audit_id}