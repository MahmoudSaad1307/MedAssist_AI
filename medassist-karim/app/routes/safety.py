import psycopg
from fastapi import APIRouter, Depends, Request
from fastapi.concurrency import run_in_threadpool
from psycopg.rows import dict_row

from ..auth import require_key
from ..db import pool
from ..errors import ApiError
from ..safety_engine import match_rules

router = APIRouter()

SOURCE_TYPES = {"followup", "observation"}


def _check(source_type: str, source_id: str) -> dict:
    try:
        with pool.connection() as conn:
            cur = conn.cursor(row_factory=dict_row)

            observation = None
            answers = None
            if source_type == "observation":
                row = cur.execute(
                    "SELECT patient_id, code, value_numeric FROM observations WHERE observation_id = %s",
                    (source_id,),
                ).fetchone()
                if row is None:
                    raise ApiError(404, "SOURCE_NOT_FOUND", "Source not found")
                observation = {"code": row["code"], "value": row["value_numeric"]}
            else:
                row = cur.execute(
                    "SELECT patient_id FROM followups WHERE followup_id = %s", (source_id,)
                ).fetchone()
                if row is None:
                    raise ApiError(404, "SOURCE_NOT_FOUND", "Source not found")
                answers = cur.execute(
                    "SELECT question_id, choice, text FROM followup_answers WHERE followup_id = %s",
                    (source_id,),
                ).fetchall()
            patient_id = row["patient_id"]

            rules = cur.execute(
                "SELECT rule_id, name, description, rule_type, config, severity "
                "FROM safety_rules WHERE is_active ORDER BY rule_id"
            ).fetchall()

            for rule in match_rules(rules, observation, answers):
                # The database's unique index stops duplicate open alerts for the same source + rule
                created = cur.execute(
                    "INSERT INTO alerts (patient_id, source_type, source_id, severity, reason, detected_by, rule_id) "
                    "VALUES (%s, %s, %s, %s, %s, 'rule', %s) ON CONFLICT DO NOTHING RETURNING alert_id",
                    (patient_id, source_type, source_id, rule["severity"],
                     rule["description"] or rule["name"], rule["rule_id"]),
                ).fetchone()
                if created is not None:
                    cur.execute(
                        "SELECT log_audit(%s::text, %s::text, %s::text, %s::text, %s::text, "
                        "%s::text, %s::text, %s::text)",
                        ("system", "alert_created", "safety-check", "alert",
                         created["alert_id"], None, None, patient_id),
                    )

            alerts = cur.execute(
                "SELECT alert_id, severity, reason, detected_by, status FROM alerts "
                "WHERE source_type = %s AND source_id = %s AND status IN ('open', 'acknowledged') "
                "ORDER BY created_at, alert_id",
                (source_type, source_id),
            ).fetchall()
    except psycopg.Error:
        raise ApiError(500, "INTERNAL_ERROR", "Unexpected failure")

    return {
        "source_type": source_type,
        "source_id": source_id,
        "patient_id": patient_id,
        "flagged": len(alerts) > 0,
        "alerts": alerts,
    }


@router.post("/safety-check", dependencies=[Depends(require_key)])
async def safety_check(request: Request) -> dict:
    try:
        body = await request.json()
    except Exception:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be valid JSON"])

    if not isinstance(body, dict):
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", ["body must be a JSON object"])

    errors = []
    source_type = body.get("source_type")
    source_id = body.get("source_id")
    if not (isinstance(source_type, str) and source_type in SOURCE_TYPES):
        errors.append("source_type must be followup or observation")
    if not (isinstance(source_id, str) and source_id.strip()):
        errors.append("source_id is required")
    if errors:
        raise ApiError(400, "INVALID_INPUT", "Missing or invalid input", errors)

    return await run_in_threadpool(_check, source_type, source_id)
