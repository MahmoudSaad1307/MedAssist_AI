"""Karim's logic: safety check (K1), patient timeline (K2) and review of clinical drafts (S4).

Runs inside the gateway the same way the other repositories do: psycopg2 + get_db_cursor, AppError for
every error. Needs PostgreSQL migrated by the gateway's Alembic chain up to 0006_karim_safety_review
(public and sandbox). The timeline skips any table that is not there yet.
"""
import uuid
from contextlib import contextmanager
from datetime import datetime, time, timedelta
from typing import Any, Dict, List, Optional

import psycopg2
import psycopg2.errors
from psycopg2.extras import Json

from core.errors import AppError
from core.safety_engine import match_rules
from core.time import CAIRO_TZ
from database import get_db_cursor
from repositories.store import _use_postgres


def new_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:12]}"


def iso_egypt(dt: datetime) -> str:
    return dt.astimezone(CAIRO_TZ).isoformat(timespec="seconds")


@contextmanager
def _db():
    """One database cursor. Memory mode and missing migrations give a clear 503, never a crash."""
    if not _use_postgres():
        raise AppError(503, "INTERNAL_ERROR", "This feature needs the PostgreSQL database")
    try:
        with get_db_cursor() as cur:
            yield cur
    except (AppError, psycopg2.errors.IntegrityError):
        raise  # the caller handles these
    except (psycopg2.errors.UndefinedTable, psycopg2.errors.UndefinedColumn) as exc:
        raise AppError(503, "INTERNAL_ERROR", "Database migrations are not fully applied") from exc
    except psycopg2.Error as exc:
        raise AppError(500, "INTERNAL_ERROR", "Unexpected failure") from exc


def write_audit(cur, actor, action, workflow_id, entity_type=None, entity_id=None, patient_id=None) -> None:
    """Ids only, never health details."""
    cur.execute(
        "INSERT INTO audit_log (audit_id, actor, action, workflow_id, entity_type, entity_id, details) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (new_id("aud"), actor, action, workflow_id or "unspecified", entity_type, entity_id,
         Json({"patient_id": patient_id} if patient_id else {})),
    )


# --------------------------------------------------------------------------------------
# Rules
# --------------------------------------------------------------------------------------
OP_SYMBOLS = {"gt": ">", "gte": ">=", "lt": "<", "lte": "<="}

# Built in: a lab value the lab workflow already marked 'critical'
BUILTIN_RULES = [{
    "rule_id": "builtin_critical_flag", "rule_type": "flag", "config": {"flag": "critical"},
    "priority": "urgent", "name_ar": "قيمة تحليل حرجة", "name_en": "Critical lab value",
}]


def load_rules(cur) -> List[Dict[str, Any]]:
    rules = list(BUILTIN_RULES)
    cur.execute("SELECT rule_id, rule_name_ar, rule_name_en, parameter, operator, threshold, priority "
                "FROM rules_config WHERE is_active ORDER BY rule_id")
    for r in cur.fetchall():
        rules.append({
            "rule_id": r["rule_id"], "rule_type": "threshold",
            "config": {"code": r["parameter"], "op": OP_SYMBOLS[r["operator"]], "value": r["threshold"]},
            "priority": r["priority"], "name_ar": r["rule_name_ar"], "name_en": r["rule_name_en"],
        })
    cur.execute("SELECT rule_id, rule_type, name_ar, name_en, config, priority "
                "FROM safety_text_rules WHERE is_active ORDER BY rule_id")
    for r in cur.fetchall():
        rules.append({
            "rule_id": r["rule_id"], "rule_type": r["rule_type"], "config": r["config"],
            "priority": r["priority"], "name_ar": r["name_ar"], "name_en": r["name_en"],
        })
    return rules


# --------------------------------------------------------------------------------------
# K1: safety check
# --------------------------------------------------------------------------------------
INSERT_ALERT = (
    "INSERT INTO alerts (alert_id, source, patient_id, patient_name, doctor_id, priority, reason_ar, reason_en, "
    "status, source_type, source_id, rule_id, detected_by) "
    "VALUES (%s, %s, %s, (SELECT p.full_name FROM patients p WHERE p.patient_id = %s), "
    "(SELECT v.doctor_id FROM visits v WHERE v.patient_id = %s "
    "ORDER BY v.visited_at DESC LIMIT 1), %s, %s, %s, 'open', %s, %s, %s, 'rule') "
    "ON CONFLICT DO NOTHING RETURNING alert_id"
)


def safety_check(source_type: str, source_id: str, patient_id: Optional[str],
                 answers: Optional[List[Dict[str, Any]]], actor: str = "system") -> Dict[str, Any]:
    with _db() as cur:
        observation = None
        if source_type == "observation":
            cur.execute("SELECT patient_id, test_name, value_num, flag FROM observations WHERE observation_id = %s",
                        (source_id,))
            row = cur.fetchone()
            if row is None:
                raise AppError(404, "SOURCE_NOT_FOUND", "Source not found")
            patient_id = row["patient_id"]
            observation = {"code": row["test_name"], "value": row["value_num"], "flag": row["flag"]}

        elif source_type == "symptom_report":
            cur.execute("SELECT patient_id, raw_text, result FROM ai_analysis "
                        "WHERE analysis_id = %s AND kind = 'symptom_report'", (source_id,))
            row = cur.fetchone()
            if row is None:
                raise AppError(404, "SOURCE_NOT_FOUND", "Source not found")
            patient_id = row["patient_id"]
            text = row["raw_text"] or ""
            confirmed = (row["result"] or {}).get("confirmed_symptoms")
            if confirmed:
                import json
                text += " " + json.dumps(confirmed, ensure_ascii=False)
            answers = [{"question_id": "symptom_text", "choice": None, "text": text}]

        else:  # followup: the caller owns the follow-up tables and sends the answers
            cur.execute("SELECT 1 FROM patients WHERE patient_id = %s", (patient_id,))
            if cur.fetchone() is None:
                raise AppError(404, "PATIENT_NOT_FOUND", "Unknown patient_id")

        for rule in match_rules(load_rules(cur), observation, answers):
            cur.execute(INSERT_ALERT, (new_id("alt"), source_type, patient_id, patient_id, patient_id, rule["priority"],
                                       rule["name_ar"], rule["name_en"], source_type, source_id, rule["rule_id"]))
            created = cur.fetchone()
            if created is not None:  # a new alert (an existing open one is returned below instead)
                write_audit(cur, actor, "alert_created", "safety-flag-detection", "alert", created["alert_id"], patient_id)

        cur.execute("SELECT alert_id, priority, reason_ar, reason_en, detected_by, status FROM alerts "
                    "WHERE source_type = %s AND source_id = %s AND status IN ('open', 'acknowledged') "
                    "ORDER BY created_at, alert_id", (source_type, source_id))
        alerts = [dict(a) for a in cur.fetchall()]

    return {"source_type": source_type, "source_id": source_id, "patient_id": patient_id,
            "flagged": len(alerts) > 0, "alerts": alerts}


# --------------------------------------------------------------------------------------
# K2: timeline  (each block is used only if its tables exist)
# --------------------------------------------------------------------------------------
PATIENT_TYPES = ["visit", "appointment", "lab", "medication", "document",
                 "symptom_report", "ai_summary", "lab_explanation"]
DOCTOR_TYPES = PATIENT_TYPES + ["clinical_note", "alert", "audit"]
GATED_TYPES = ("ai_summary", "lab_explanation", "symptom_report")  # patients see these only when approved

ENTITY_BLOCKS = [
    (["appointments"], "SELECT 'appointment'::text AS entity_type, appointment_id AS entity_id FROM appointments WHERE patient_id = %(pid)s"),
    (["alerts"], "SELECT 'alert'::text, alert_id FROM alerts WHERE patient_id = %(pid)s"),
    (["visits"], "SELECT 'visit'::text, visit_id FROM visits WHERE patient_id = %(pid)s"),
    (["observations"], "SELECT 'observation'::text, observation_id FROM observations WHERE patient_id = %(pid)s"),
    (["medical_documents"], "SELECT 'document'::text, document_id FROM medical_documents WHERE patient_id = %(pid)s"),
    (["lab_explanation_drafts"], "SELECT 'lab_explanation'::text, explanation_id FROM lab_explanation_drafts WHERE patient_id = %(pid)s"),
    (["ai_analysis"], "SELECT kind::text, analysis_id FROM ai_analysis WHERE patient_id = %(pid)s"),
    (["patient_summaries"], "SELECT 'patient_summary'::text, summary_id FROM patient_summaries WHERE patient_id = %(pid)s"),
]

EVENT_BLOCKS = [
    (["visits"],
     "SELECT 'visit:' || v.visit_id AS event_id, 'visit'::text AS event_type, v.visited_at AS event_at, "
     "COALESCE(v.reason, 'Visit') AS title, NULL::text AS detail, 'completed'::text AS status, "
     "'visit'::text AS entity_type, v.visit_id AS entity_id FROM visits v WHERE v.patient_id = %(pid)s"),
    (["appointments", "doctors"],
     "SELECT 'appointment:' || a.appointment_id, 'appointment', a.start_at, "
     "'Appointment with ' || COALESCE(d.full_name, a.doctor_id), NULL::text, a.status, 'appointment', a.appointment_id "
     "FROM appointments a LEFT JOIN doctors d ON d.doctor_id = a.doctor_id WHERE a.patient_id = %(pid)s"),
    (["observations"],
     "SELECT 'lab:' || o.observation_id, 'lab', o.observed_at, o.test_name, "
     "COALESCE(trim_scale(o.value_num)::text, o.value_text) || COALESCE(' ' || o.unit, ''), "
     "COALESCE(o.flag, 'normal'), 'observation', o.observation_id FROM observations o WHERE o.patient_id = %(pid)s"),
    (["medications"],
     "SELECT 'medication:' || m.id::text, 'medication', (m.since::text || ' 00:00:00+02:00')::timestamptz, "
     "m.name, m.dose, 'active', 'medication', m.id::text FROM medications m "
     "WHERE m.patient_id = %(pid)s AND m.since IS NOT NULL"),
    (["medical_documents"],
     "SELECT 'document:' || md.document_id, 'document', md.uploaded_at, md.file_name, NULL::text, md.status, "
     "'medical_document', md.document_id FROM medical_documents md WHERE md.patient_id = %(pid)s"),
    (["ai_analysis"],
     "SELECT x.kind || ':' || x.analysis_id, x.kind, x.created_at, "
     "CASE x.kind WHEN 'symptom_report' THEN 'Symptom report' ELSE 'Clinical note' END, NULL::text, "
     "CASE x.review_status WHEN 'pending' THEN 'draft' ELSE x.review_status END, x.kind, x.analysis_id "
     "FROM ai_analysis x WHERE x.patient_id = %(pid)s"),
    (["patient_summaries"],
     "SELECT 'ai_summary:' || s.summary_id, 'ai_summary', s.created_at, 'Patient record summary', NULL::text, "
     "s.approval_status, 'patient_summary', s.summary_id FROM patient_summaries s WHERE s.patient_id = %(pid)s"),
    (["lab_explanation_drafts"],
     "SELECT 'lab_explanation:' || e.explanation_id, 'lab_explanation', e.created_at, 'Lab report explanation', "
     "NULL::text, CASE e.review_status WHEN 'pending' THEN 'draft' ELSE e.review_status END, "
     "'lab_explanation', e.explanation_id "
     "FROM lab_explanation_drafts e WHERE e.patient_id = %(pid)s"),
    (["alerts"],
     "SELECT 'alert:' || al.alert_id, 'alert', al.created_at, 'Alert (' || al.priority || ')', NULL::text, "
     "al.status, 'alert', al.alert_id FROM alerts al WHERE al.patient_id = %(pid)s"),
    (["audit_log"],
     "SELECT 'audit:' || au.audit_id, 'audit', au.logged_at, au.action, NULL::text, NULL::text, "
     "au.entity_type, au.entity_id FROM audit_log au WHERE au.details->>'patient_id' = %(pid)s "
     "OR EXISTS (SELECT 1 FROM patient_entities pe WHERE pe.entity_type = au.entity_type AND pe.entity_id = au.entity_id)"),
]

FILTER = (
    " FROM events WHERE event_type = ANY(%(types)s::text[]) "
    "AND (NOT %(gate)s::boolean OR event_type NOT IN ('ai_summary', 'lab_explanation', 'symptom_report') "
    "OR status = 'approved') "
    "AND (%(from_ts)s::timestamptz IS NULL OR event_at >= %(from_ts)s::timestamptz) "
    "AND (%(to_ts)s::timestamptz IS NULL OR event_at < %(to_ts)s::timestamptz)"
)


def _events_cte(existing: set) -> str:
    ents = [sql for tables, sql in ENTITY_BLOCKS if set(tables) <= existing]
    evs = [sql for tables, sql in EVENT_BLOCKS if set(tables) <= existing]
    if not evs:
        evs = ["SELECT NULL::text AS event_id, NULL::text AS event_type, NULL::timestamptz AS event_at, "
               "NULL::text AS title, NULL::text AS detail, NULL::text AS status, NULL::text AS entity_type, "
               "NULL::text AS entity_id WHERE false"]
    if not ents:
        ents = ["SELECT NULL::text AS entity_type, NULL::text AS entity_id WHERE false"]
    return ("WITH patient_entities AS (" + " UNION ALL ".join(ents) + "), "
            "events AS (" + " UNION ALL ".join(evs) + ") ")


def timeline(patient_id: str, audience: str, types: Optional[List[str]], from_date, to_date,
             order: str, limit: int, offset: int) -> Dict[str, Any]:
    allowed = PATIENT_TYPES if audience == "patient" else DOCTOR_TYPES
    # A type the viewer may not see is silently left out (never revealed)
    wanted = [t for t in (types or allowed) if t in allowed]
    direction = "DESC" if order == "desc" else "ASC"
    params = {
        "pid": patient_id, "types": wanted, "gate": audience == "patient",
        "from_ts": datetime.combine(from_date, time.min, tzinfo=CAIRO_TZ) if from_date else None,
        "to_ts": datetime.combine(to_date + timedelta(days=1), time.min, tzinfo=CAIRO_TZ) if to_date else None,
        "limit": limit, "offset": offset,
    }
    with _db() as cur:
        cur.execute("SELECT 1 FROM patients WHERE patient_id = %s", (patient_id,))
        if cur.fetchone() is None:
            raise AppError(404, "PATIENT_NOT_FOUND", "Unknown patient_id")
        if not wanted:
            return {"items": [], "total": 0}

        cur.execute("SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema()")
        cte = _events_cte({r["table_name"] for r in cur.fetchall()})

        cur.execute(cte + "SELECT count(*) AS n" + FILTER, params)
        total = cur.fetchone()["n"]
        cur.execute(cte + "SELECT event_id, event_type, event_at, title, detail, status, entity_type, entity_id"
                    + FILTER + f" ORDER BY event_at {direction}, event_id {direction} "
                    "LIMIT %(limit)s OFFSET %(offset)s", params)
        rows = cur.fetchall()

    return {"items": [{
        "event_id": r["event_id"], "event_type": r["event_type"], "event_at": iso_egypt(r["event_at"]),
        "title": r["title"], "detail": r["detail"], "status": r["status"],
        "entity_type": r["entity_type"], "entity_id": r["entity_id"],
    } for r in rows], "total": total}


# --------------------------------------------------------------------------------------
# S4 for clinical drafts: symptom_report / clinical_note (ai_analysis) and lab_explanation
# The review is applied here, in one transaction, so it no longer depends on the old
# 04_beshoy apply_review() trigger (not part of the Alembic chain). If that trigger still exists
# on an older database it runs on the approvals INSERT and does the same thing first.
# --------------------------------------------------------------------------------------
REVIEW_TYPES = {"symptom_report", "clinical_note", "lab_explanation"}
DECISIONS = {"approve", "edit", "reject"}
REQUIRE_CITATIONS = True  # a lab explanation must cite what it was written from before a patient can see it
NOTE_FIELDS = ("complaint", "history", "vitals", "assessment", "plan")


def _is_text(v: object) -> bool:
    return isinstance(v, str) and v.strip() != ""


def clean_review(body: Dict[str, Any], reviewer_id: Optional[str]) -> Dict[str, Any]:
    """reviewer_id always comes from the verified JWT; any reviewer_id in the body is ignored."""
    errors: List[str] = []
    entity_type, decision = body.get("entity_type"), body.get("decision")
    edited_fields, reason = body.get("edited_fields"), body.get("reason")

    if not (isinstance(entity_type, str) and entity_type in REVIEW_TYPES):
        errors.append("entity_type must be symptom_report, clinical_note, or lab_explanation")
    if not _is_text(body.get("entity_id")):
        errors.append("entity_id is required")
    if not (isinstance(decision, str) and decision in DECISIONS):
        errors.append("decision must be approve, edit, or reject")
    if not _is_text(reviewer_id):
        errors.append("reviewer_id is required")

    if decision == "edit":
        if not isinstance(edited_fields, dict) or not edited_fields:
            errors.append("edited_fields must be a non-empty object for edit")
        elif entity_type == "lab_explanation" and (
                set(edited_fields) != {"summary"} or not _is_text(edited_fields.get("summary"))):
            errors.append('for lab_explanation, edited_fields may only contain a non-empty "summary"')
    elif edited_fields is not None:
        errors.append("edited_fields must be null unless decision is edit")

    if decision == "reject":
        if not _is_text(reason):
            errors.append("reason is required for reject")
    elif reason is not None and not isinstance(reason, str):
        errors.append("reason must be a string or null")

    if errors:
        raise AppError(400, "INVALID_INPUT", "Missing or invalid input", errors)
    return {"entity_type": entity_type, "entity_id": body["entity_id"].strip(), "decision": decision,
            "reviewer_id": reviewer_id, "edited_fields": edited_fields if decision == "edit" else None,
            "reason": reason.strip() if decision == "reject" else None}


def _bad(detail: str) -> AppError:
    return AppError(400, "INVALID_INPUT", "Missing or invalid input", [detail])


def _require_doctor(cur, reviewer_id: str) -> None:
    cur.execute("SELECT 1 FROM doctors WHERE doctor_id = %s", (reviewer_id,))
    if cur.fetchone() is None:
        raise AppError(403, "FORBIDDEN", "Only a doctor can review clinical drafts")


def _review_analysis(cur, d: Dict[str, Any], status: str) -> str:
    cur.execute("SELECT analysis_id, patient_id, visit_id, kind, result, review_status FROM ai_analysis "
                "WHERE analysis_id = %s AND kind = %s FOR UPDATE", (d["entity_id"], d["entity_type"]))
    a = cur.fetchone()
    if a is None:
        raise AppError(404, "ENTITY_NOT_FOUND", "Entity not found")
    if a["review_status"] != "pending":
        raise AppError(409, "ALREADY_REVIEWED", "Already reviewed")
    _require_doctor(cur, d["reviewer_id"])

    result = dict(a["result"] or {})
    if status == "approved":
        if d["edited_fields"]:
            result.update(d["edited_fields"])  # shallow patch of the draft only, never ids/status
        if a["kind"] == "clinical_note":
            if set(result) - set(NOTE_FIELDS) or any(not _is_text(result.get(k)) for k in NOTE_FIELDS):
                raise _bad(f"a clinical note needs exactly these non-empty fields: {', '.join(NOTE_FIELDS)}")
            cur.execute("SELECT patient_id, doctor_id FROM visits WHERE visit_id = %s FOR UPDATE", (a["visit_id"],))
            v = cur.fetchone()
            if v is None or v["patient_id"] != a["patient_id"]:
                raise _bad("the clinical note is not linked to a valid visit")
            if v["doctor_id"] != d["reviewer_id"]:
                raise AppError(403, "FORBIDDEN", "Only the visit's doctor can approve this clinical note")
            cur.execute("UPDATE visits SET chief_complaint = %s, clinical_notes = %s WHERE visit_id = %s",
                        (result["complaint"], Json(result), a["visit_id"]))
        elif not isinstance(result.get("confirmed_symptoms"), list) or set(result) - {"confirmed_symptoms"}:
            raise _bad('a symptom report may only contain a "confirmed_symptoms" list')

    _insert_approval(cur, d, status)
    cur.execute("UPDATE ai_analysis SET result = %s, review_status = %s, reviewed_by = %s, reviewed_at = now(), "
                "reject_reason = %s WHERE analysis_id = %s",
                (Json(result), status, d["reviewer_id"], d["reason"] if status == "rejected" else None,
                 d["entity_id"]))
    return a["patient_id"]


def _review_lab_explanation(cur, d: Dict[str, Any], status: str) -> str:
    cur.execute("SELECT patient_id, review_status, sources FROM lab_explanation_drafts "
                "WHERE explanation_id = %s FOR UPDATE", (d["entity_id"],))
    row = cur.fetchone()
    if row is None:
        raise AppError(404, "ENTITY_NOT_FOUND", "Entity not found")
    if row["review_status"] != "pending":
        raise AppError(409, "ALREADY_REVIEWED", "Already reviewed")
    _require_doctor(cur, d["reviewer_id"])
    if status == "approved" and REQUIRE_CITATIONS and not row["sources"]:
        raise _bad("explanation has no citations")
    new_text = d["edited_fields"]["summary"].strip() if d["edited_fields"] else None
    _insert_approval(cur, d, status)
    cur.execute("UPDATE lab_explanation_drafts SET text = COALESCE(%s, text), review_status = %s, "
                "reviewed_by = %s, reviewed_at = now(), review_reason = %s WHERE explanation_id = %s",
                (new_text, status, d["reviewer_id"], d["reason"], d["entity_id"]))
    return row["patient_id"]


def _insert_approval(cur, d: Dict[str, Any], status: str) -> None:
    cur.execute(
        "INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id, "
        "reason, edited_fields, reviewed_at) VALUES (%s, %s, %s, %s, %s, %s, %s, now())",
        (new_id("apr"), d["entity_type"], d["entity_id"], status, d["reviewer_id"], d["reason"],
         Json(d["edited_fields"]) if d["edited_fields"] is not None else None))


def review(d: Dict[str, Any]) -> Dict[str, Any]:
    status = "rejected" if d["decision"] == "reject" else "approved"
    try:
        with _db() as cur:
            if d["entity_type"] == "lab_explanation":
                patient_id = _review_lab_explanation(cur, d, status)
            else:
                patient_id = _review_analysis(cur, d, status)
            write_audit(cur, d["reviewer_id"], f"review_{d['decision']}", "human-approval",
                        d["entity_type"], d["entity_id"], patient_id)
            cur.execute("SELECT now() AS reviewed_at")
            reviewed_at = cur.fetchone()["reviewed_at"]
    except psycopg2.errors.IntegrityError as e:
        if e.pgcode == "23505":  # a second approval row for the same draft (unique index)
            raise AppError(409, "ALREADY_REVIEWED", "Already reviewed")
        raise AppError(400, "INVALID_INPUT", "Missing or invalid input")

    return {"entity_type": d["entity_type"], "entity_id": d["entity_id"], "review_status": status,
            "reviewed_by": d["reviewer_id"], "reviewed_at": iso_egypt(reviewed_at)}
