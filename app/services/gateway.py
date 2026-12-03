"""Shared services S1-S6 (contract Part 5), implemented in Python.

S1 /api/tts         Groq Orpheus TTS
S2 /api/llm         Groq GPT-OSS (audited automatically)
S3 /api/embed       hosted multilingual embeddings
S4 /api/approvals   Karim's approval gate -> calls the DB function apply_review()
S5 /api/audit       Karim's audit log     -> calls the DB function log_audit()
S6 /api/transcribe  Groq Whisper STT
"""
from __future__ import annotations

import logging

import psycopg
from psycopg.types.json import Jsonb

from app import db
from app.config import settings
from app.errors import ApiError, invalid_input
from app.providers import embeddings, llm, stt, tts
from app.services.audit import log_audit
from app.timeutil import iso
from app.validation import check_enum, check_language, max_len, require

log = logging.getLogger("medassist.gateway")


# --------------------------------------------------------------------------- S1
def tts_service(body: dict) -> dict:
    require(body, "text", "language")
    if len(body["text"]) > 5000:
        raise ApiError(400, "TEXT_TOO_LONG", "Text is longer than 5000 characters")
    check_enum(body["language"], ("ar", "en"), "language")
    speed = body.get("speed")
    speed = 1.0 if speed is None else speed
    if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not 0.75 <= speed <= 2.0:
        raise invalid_input("speed is out of range", ["speed must be between 0.75 and 2.0"])
    return tts.tts_endpoint(body["text"], body["language"], body.get("voice"), float(speed))


# --------------------------------------------------------------------------- S2
def llm_service(body: dict) -> dict:
    require(body, "workflow_id", "prompt_version", "system_prompt", "user_prompt")
    schema = body.get("response_schema")
    if schema is not None and not isinstance(schema, dict):
        raise invalid_input("response_schema must be an object or null", ["response_schema must be a JSON object"])
    temperature = body.get("temperature")
    temperature = 0.2 if temperature is None else temperature
    if isinstance(temperature, bool) or not isinstance(temperature, (int, float)) or not 0 <= temperature <= 1:
        raise invalid_input("temperature is out of range", ["temperature must be between 0 and 1"])
    return llm.generate(workflow_id=body["workflow_id"], prompt_version=body["prompt_version"],
                        system_prompt=body["system_prompt"], user_prompt=body["user_prompt"],
                        response_schema=schema, temperature=float(temperature))


# --------------------------------------------------------------------------- S3
def embed_service(body: dict) -> dict:
    texts = body.get("texts")
    if not isinstance(texts, list) or not texts:
        raise invalid_input("texts must be a non-empty list", ["texts is required"])
    if len(texts) > 64:
        raise invalid_input("Too many texts", ["texts: max 64 per call"])
    if any(not isinstance(t, str) or not t.strip() for t in texts):
        raise invalid_input("Every text must be a non-empty string", ["texts: empty item"])
    if any(len(t) > 2000 for t in texts):
        raise invalid_input("A text is too long", ["texts: max 2000 characters each"])
    vectors = embeddings.embed(texts, "passage", workflow_id="embed")
    return {"vectors": vectors, "model": settings.EMBEDDING_MODEL, "dimensions": len(vectors[0])}


# --------------------------------------------------------------------------- S4
EDITABLE_FIELDS = {"education_content": ("title", "text", "caption", "alt_text", "audio_transcript"),
                   "followup_summary": ("ai_summary",)}


def approvals_service(body: dict) -> dict:
    require(body, "entity_type", "entity_id", "decision", "reviewer_id")
    check_enum(body["entity_type"], tuple(EDITABLE_FIELDS), "entity_type")
    check_enum(body["decision"], ("approve", "edit", "reject"), "decision")
    edited, reason = body.get("edited_fields"), body.get("reason")
    if body["decision"] == "reject" and not (reason or "").strip():
        raise invalid_input("reason is required for reject", ["reason is required when decision is reject"])
    if body["decision"] == "edit":
        if not isinstance(edited, dict) or not edited:
            raise invalid_input("edited_fields is required for edit", ["edited_fields must be a non-empty object"])
        allowed = EDITABLE_FIELDS[body["entity_type"]]
        bad = [k for k in edited if k not in allowed]
        if bad or any(not isinstance(v, str) or not v.strip() for v in edited.values()):
            raise invalid_input("edited_fields has unknown or empty fields",
                                [f"edited_fields: allowed keys are {', '.join(allowed)} (non-empty text)"])
    elif edited is not None:
        raise invalid_input("edited_fields is only allowed for edit", ["edited_fields must be null"])
    if reason is not None:
        max_len(reason, "reason", 1000)
    try:
        row = db.fetch_one("SELECT * FROM apply_review(%s, %s, %s, %s, %s, %s)",
                           (body["entity_type"], body["entity_id"], body["decision"], body["reviewer_id"],
                            Jsonb(edited) if body["decision"] == "edit" else None,
                            reason if body["decision"] == "reject" else None))
    except psycopg.errors.RaiseException as exc:
        code = (exc.diag.message_primary or "").split(":")[0].strip()
        if code == "ENTITY_NOT_FOUND":
            raise ApiError(404, code, "Item to review not found")
        if code == "ALREADY_REVIEWED":
            raise ApiError(409, code, "Item was already reviewed")
        details = None
        if body["entity_type"] == "education_content" and body["decision"] != "reject":
            details = ["reviewer_id must be an active doctor; content must have sources"]
        else:
            details = ["reviewer_id must be an active doctor id (e.g. doc_003)"]
        raise invalid_input("Review was refused", details)
    if body["entity_type"] == "education_content" and body["decision"] == "edit":
        from app.services import education  # local import: education imports shared services too
        education.after_review_edit(body["entity_id"], edited)
    return {"entity_type": row["entity_type"], "entity_id": row["entity_id"], "review_status": row["review_status"],
            "reviewed_by": row["reviewed_by"], "reviewed_at": iso(row["reviewed_at"])}


# --------------------------------------------------------------------------- S5
def audit_service(body: dict) -> dict:
    require(body, "actor", "action")
    for f in ("actor", "action", "workflow_id", "entity_type", "entity_id", "model", "prompt_version", "patient_id"):
        if body.get(f) is not None:
            max_len(str(body[f]), f, 200)
    audit_id = log_audit(actor=body["actor"], action=body["action"], workflow_id=body.get("workflow_id"),
                         entity_type=body.get("entity_type"), entity_id=body.get("entity_id"),
                         model=body.get("model"), prompt_version=body.get("prompt_version"),
                         patient_id=body.get("patient_id"))
    return {"audit_id": audit_id}


# --------------------------------------------------------------------------- S6
def transcribe_service(body: dict) -> dict:
    require(body, "audio_url", "language")
    check_language(body["language"])
    return stt.transcribe(body["audio_url"], body["language"])
