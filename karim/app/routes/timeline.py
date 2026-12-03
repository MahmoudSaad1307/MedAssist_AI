from datetime import date

import psycopg
from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from psycopg.rows import dict_row

from ..auth import require_key
from ..db import pool
from ..errors import ApiError

router = APIRouter()

PATIENT_TYPES = ["visit", "appointment", "lab", "vital", "medication",
                 "followup", "ai_summary", "lab_explanation"]
DOCTOR_TYPES = PATIENT_TYPES + ["alert", "audit"]

# The shared view, plus lab explanations and the observation value
EVENTS_CTE = """
WITH events AS (
  SELECT t.event_id, t.event_type, t.event_at, t.title, t.status, t.entity_type, t.entity_id,
         CASE WHEN o.observation_id IS NOT NULL
              THEN COALESCE(o.value_numeric::text, o.value_text) || COALESCE(' ' || o.unit, '')
         END AS detail
    FROM timeline_events t
    LEFT JOIN observations o ON t.entity_type = 'observation' AND o.observation_id = t.entity_id
   WHERE t.patient_id = %(patient_id)s
  UNION ALL
  SELECT 'lab_explanation:' || e.explanation_id, 'lab_explanation'::text, e.created_at,
         'Lab report explanation'::text,
         CASE e.review_status WHEN 'pending' THEN 'draft' ELSE e.review_status END,
         'lab_explanation'::text, e.explanation_id, NULL::text
    FROM lab_explanations e
   WHERE e.patient_id = %(patient_id)s
)
"""

FILTER = """
  FROM events
 WHERE event_type = ANY(%(types)s::text[])
   AND (NOT %(gate)s::boolean OR event_type NOT IN ('ai_summary', 'lab_explanation') OR status = 'approved')
   AND (%(from_date)s::date IS NULL OR event_at >= %(from_date)s::date::timestamptz)
   AND (%(to_date)s::date IS NULL OR event_at < (%(to_date)s::date + 1)::timestamptz)
"""


def _parse_date(value: object, name: str, errors: list[str]) -> date | None:
    if value is None:
        return None
    if isinstance(value, str) and len(value) == 10:
        try:
            return date.fromisoformat(value)
        except ValueError:
            pass
    errors.append(f"{name} must be a date like 2026-11-10 or null")
    return None


def _is_int(v: object) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _clean(body: object) -> dict:
    if not isinstance(body, dict):
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be a JSON object"])

    errors: list[str] = []

    patient_id = body.get("patient_id")
    if not (isinstance(patient_id, str) and patient_id.strip()):
        errors.append("patient_id is required")

    audience = body.get("audience")
    if audience not in ("patient", "doctor"):
        errors.append("audience must be patient or doctor")

    types = body.get("types")
    if types is not None:
        if not (isinstance(types, list) and types and all(isinstance(t, str) for t in types)):
            errors.append("types must be a non-empty list of strings or null")
        elif any(t not in DOCTOR_TYPES for t in types):
            errors.append("types contains an unknown event type")

    from_date = _parse_date(body.get("from_date"), "from_date", errors)
    to_date = _parse_date(body.get("to_date"), "to_date", errors)
    if from_date and to_date and from_date > to_date:
        errors.append("from_date must not be after to_date")

    order = body.get("order", "asc")
    if order not in ("asc", "desc"):
        errors.append("order must be asc or desc")

    limit = body.get("limit", 100)
    if not (_is_int(limit) and 1 <= limit <= 500):
        errors.append("limit must be a whole number from 1 to 500")

    offset = body.get("offset", 0)
    if not (_is_int(offset) and offset >= 0):
        errors.append("offset must be a whole number, 0 or more")

    if errors:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", errors)

    return {
        "patient_id": patient_id, "audience": audience, "types": types,
        "from_date": from_date, "to_date": to_date,
        "order": order, "limit": limit, "offset": offset,
    }


def _timeline(d: dict) -> dict:
    allowed = PATIENT_TYPES if d["audience"] == "patient" else DOCTOR_TYPES
    # A type the viewer may not see is silently left out (never revealed)
    types = [t for t in (d["types"] or allowed) if t in allowed]
    direction = "DESC" if d["order"] == "desc" else "ASC"

    params = {
        "patient_id": d["patient_id"],
        "types": types,
        "gate": d["audience"] == "patient",   # patients only get approved AI content
        "from_date": d["from_date"],
        "to_date": d["to_date"],
        "limit": d["limit"],
        "offset": d["offset"],
    }

    try:
        with pool.connection() as conn:
            cur = conn.cursor(row_factory=dict_row)
            known = cur.execute(
                "SELECT 1 FROM patients WHERE patient_id = %s", (d["patient_id"],)
            ).fetchone()
            if known is None:
                raise ApiError(404, "PATIENT_NOT_FOUND", "Unknown patient_id")
            if not types:
                return {"items": [], "total": 0}

            total = cur.execute(EVENTS_CTE + "SELECT count(*) AS n " + FILTER, params).fetchone()["n"]
            rows = cur.execute(
                EVENTS_CTE
                + "SELECT event_id, event_type, event_at, title, detail, status, entity_type, entity_id "
                + FILTER
                + f" ORDER BY event_at {direction}, event_id {direction} LIMIT %(limit)s OFFSET %(offset)s",
                params,
            ).fetchall()
    except psycopg.Error:
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")

    items = [
        {
            "event_id": r["event_id"],
            "event_type": r["event_type"],
            "event_at": r["event_at"].isoformat(timespec="seconds"),  # e.g. 2026-11-02T11:30:00+02:00
            "title": r["title"],
            "detail": r["detail"],
            "status": r["status"],
            "entity_type": r["entity_type"],
            "entity_id": r["entity_id"],
        }
        for r in rows
    ]
    return {"items": items, "total": total}


@router.post("/timeline", dependencies=[Depends(require_key)])
async def timeline(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be valid JSON"])

    data = _clean(body)
    return await run_in_threadpool(_timeline, data)