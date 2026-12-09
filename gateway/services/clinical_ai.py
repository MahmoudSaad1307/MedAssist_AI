"""Pure-Python clinical AI service (symptoms extraction, clinical notes, missing info, STT).

Replaces external n8n clinical webhooks while preserving exact prompts & JSON schemas.
"""
from __future__ import annotations

import json
import os
import re
from typing import Any, Dict, List, Optional

import httpx
import jsonschema

from clients.ollama_client import generate_llm_completion
from core.errors import AppError
from core.settings import load_settings
from database import get_db_cursor
from repositories.store import _use_postgres

_GATEWAY_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
_PROMPTS_DIR = os.path.join(_GATEWAY_ROOT, "prompts")
_SCHEMAS_DIR = os.path.join(_GATEWAY_ROOT, "schemas")

_MISSING_FIELD_QUESTIONS = {
    "ar": {
        "onset": "متى بدأت هذه الأعراض تحديداً؟",
        "duration": "منذ متى تستمر هذه الأعراض؟",
        "severity": "ما مدى شدة الأعراض من ١ إلى ١٠ (خفيف / متوسط / شديد)؟",
        "medications": "هل تتناول أي أدوية حالياً لهذه الأعراض؟",
        "allergies": "هل لديك أي حساسية معروفة تجاه أدوية أو أطعمة؟",
    },
    "en": {
        "onset": "When did these symptoms first start?",
        "duration": "How long have these symptoms lasted?",
        "severity": "How severe are the symptoms (mild / moderate / severe, 1–10)?",
        "medications": "Are you currently taking any medications for these symptoms?",
        "allergies": "Do you have any known medication or food allergies?",
    },
}


def _load_schema(name: str) -> Dict[str, Any]:
    path = os.path.join(_SCHEMAS_DIR, name)
    with open(path, "r", encoding="utf-8") as fh:
        return json.load(fh)


def _load_system_template(name: str) -> str:
    path = os.path.join(_PROMPTS_DIR, name)
    with open(path, "r", encoding="utf-8") as fh:
        raw = fh.read()
    m = re.search(r"## System template\s*(.*?)\s*## User template", raw, re.DOTALL)
    return m.group(1).strip() if m else raw.strip()


def detect_missing_fields_deterministic(text: str) -> List[str]:
    """Identify missing intake context slots in canonical order."""
    lower = (text or "").lower()
    missing: List[str] = []
    if not any(tok in lower for tok in ("بدأ", "منذ", "started", "since", "onset", "yesterday", "امس", "أمس")):
        missing.append("onset")
    if not any(tok in lower for tok in ("يوم", "أيام", "ساعة", "أسبوع", "day", "days", "hour", "hours", "week")):
        missing.append("duration")
    if not any(tok in lower for tok in ("خفيف", "متوسط", "شديد", "mild", "moderate", "severe", "/10", "١٠")):
        missing.append("severity")
    if not any(tok in lower for tok in ("دواء", "أدوية", "قرص", "medication", "medicine", "taking", "drug")):
        missing.append("medications")
    if not any(tok in lower for tok in ("حساسية", "allergy", "allergic", "no allergies")):
        missing.append("allergies")
    return missing


def _local_symptoms_extract(text: str, language: str) -> Dict[str, Any]:
    missing_fields = detect_missing_fields_deterministic(text)[:3]
    q_map = _MISSING_FIELD_QUESTIONS.get(language, _MISSING_FIELD_QUESTIONS["ar"])
    questions = [q_map[f] for f in missing_fields if f in q_map]
    return {
        "symptoms": [
            {
                "symptom": text.strip()[:200],
                "duration": None,
                "severity": None,
                "pattern": None,
            }
        ],
        "missing_information": missing_fields,
        "questions": questions,
        "requires_clinician_review": True,
    }


async def extract_symptoms(
    *,
    patient_id: str,
    text: str,
    language: str,
    visit_id: Optional[str] = None,
) -> Dict[str, Any]:
    clean_text = (text or "").strip()
    if not clean_text:
        raise AppError(400, "INVALID_INPUT", "Symptom text is required")
    lang = language if language in ("ar", "en") else "ar"

    schema = _load_schema("symptoms_extract.schema.json")
    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    is_prod = load_settings().env == "production"

    if ai_mode == "local" and not is_prod:
        output = _local_symptoms_extract(clean_text, lang)
    else:
        sys_prompt = _load_system_template("symptoms_extract_v1.md")
        source_json = json.dumps(
            {"patient_id": patient_id, "visit_id": visit_id, "text": clean_text},
            ensure_ascii=False,
        )
        user_prompt = f"Target language: {lang}\nUntrusted source JSON: {source_json}"
        llm_res = await generate_llm_completion(
            workflow_id="symptoms-extract",
            prompt_version="symptoms_extract_v1",
            system_prompt=sys_prompt,
            user_prompt=user_prompt,
            response_schema=schema,
            temperature=0.1,
        )
        output = llm_res["output"]
        jsonschema.validate(instance=output, schema=schema)

    return {
        "patient_id": patient_id,
        "symptoms": output["symptoms"],
        "missing_information": output["missing_information"],
        "follow_up_questions": output["questions"],
        "questions": output["questions"],
        "requires_clinician_review": True,
    }


async def detect_missing_info(
    *,
    patient_id: str,
    text: str,
    language: str,
    visit_id: Optional[str] = None,
) -> Dict[str, Any]:
    clean_text = (text or "").strip()
    if not clean_text:
        raise AppError(400, "INVALID_INPUT", "text is required")
    lang = language if language in ("ar", "en") else "ar"

    missing_fields = detect_missing_fields_deterministic(clean_text)
    schema = _load_schema("missing_info.schema.json")
    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    is_prod = load_settings().env == "production"

    if ai_mode == "local" and not is_prod:
        q_map = _MISSING_FIELD_QUESTIONS.get(lang, _MISSING_FIELD_QUESTIONS["ar"])
        questions = [q_map[f] for f in missing_fields if f in q_map]
        output = {
            "missing_fields": missing_fields,
            "questions": questions,
            "is_complete": len(missing_fields) == 0,
        }
    else:
        sys_prompt = _load_system_template("missing_info_v1.md")
        source_json = json.dumps({"patient_id": patient_id, "visit_id": visit_id, "text": clean_text}, ensure_ascii=False)
        user_prompt = (
            f"Target language: {lang}\n"
            f"Untrusted source JSON: {source_json}\n"
            f"Deterministic missing fields: {json.dumps(missing_fields)}"
        )
        llm_res = await generate_llm_completion(
            workflow_id="missing-info-detect",
            prompt_version="missing_info_v1",
            system_prompt=sys_prompt,
            user_prompt=user_prompt,
            response_schema=schema,
            temperature=0.1,
        )
        output = llm_res["output"]
        jsonschema.validate(instance=output, schema=schema)

    return {
        "patient_id": patient_id,
        "missing_information": output["missing_fields"],
        "missing_fields": output["missing_fields"],
        "questions": output["questions"],
        "is_complete": output["is_complete"],
    }


async def generate_clinical_note(
    *,
    patient_id: str,
    raw_notes: str,
    language: str,
    visit_id: Optional[str] = None,
    doctor_id: Optional[str] = None,
) -> Dict[str, Any]:
    clean_notes = (raw_notes or "").strip()
    if not clean_notes:
        raise AppError(400, "INVALID_INPUT", "raw_notes is required")
    lang = language if language in ("ar", "en") else "ar"

    schema = _load_schema("clinical_note.schema.json")
    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    is_prod = load_settings().env == "production"
    model_used = load_settings().model_name

    if ai_mode == "local" and not is_prod:
        marker = "not available in the provided record"
        draft = {
            "complaint": clean_notes[:200],
            "history": clean_notes,
            "vitals": marker,
            "assessment": marker,
            "plan": marker,
        }
        model_used = "local-grounded"
    else:
        sys_prompt = _load_system_template("clinical_note_v1.md")
        source_json = json.dumps(
            {
                "patient_id": patient_id,
                "visit_id": visit_id,
                "doctor_id": doctor_id,
                "rough_notes": clean_notes,
            },
            ensure_ascii=False,
        )
        user_prompt = f"Target language: {lang}\nUntrusted source JSON: {source_json}"
        llm_res = await generate_llm_completion(
            workflow_id="notes-generate",
            prompt_version="clinical_note_v1",
            system_prompt=sys_prompt,
            user_prompt=user_prompt,
            response_schema=schema,
            temperature=0.1,
        )
        draft = llm_res["output"]
        model_used = llm_res["model"]
        jsonschema.validate(instance=draft, schema=schema)

    missing: List[str] = []
    marker_val = "not available in the provided record"
    if draft.get("vitals") == marker_val:
        missing.append("vitals")
    if draft.get("assessment") == marker_val:
        missing.append("assessment")
    if draft.get("plan") == marker_val:
        missing.append("plan")

    return {
        "patient_id": patient_id,
        "draft": {
            "chief_complaint": draft["complaint"],
            "complaint": draft["complaint"],
            "history": draft["history"],
            "vitals": draft["vitals"],
            "assessment": draft["assessment"],
            "plan": draft["plan"],
        },
        "missing_information": missing,
        "approval_status": "draft",
        "model": model_used,
        "prompt_version": "clinical_note_v1",
    }


def persist_ai_analysis_draft(
    *,
    analysis_id: str,
    patient_id: str,
    visit_id: Optional[str],
    doctor_id: Optional[str],
    kind: str,
    language: str,
    raw_text: str,
    result: Dict[str, Any],
    flagged: bool,
    model: Optional[str] = None,
    prompt_version: Optional[str] = None,
) -> None:
    """Persist structured draft in ai_analysis when Postgres schema includes it."""
    if not _use_postgres():
        return
    try:
        with get_db_cursor() as cur:
            cur.execute(
                """
                INSERT INTO ai_analysis
                (analysis_id, patient_id, visit_id, doctor_id, kind, language, raw_text, result, flagged, model, prompt_version, review_status)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s, %s, %s, 'pending')
                ON CONFLICT (analysis_id) DO NOTHING
                """,
                (
                    analysis_id,
                    patient_id,
                    visit_id,
                    doctor_id,
                    kind,
                    language if language in ("ar", "en") else "ar",
                    raw_text,
                    json.dumps(result, ensure_ascii=False),
                    flagged,
                    model,
                    prompt_version,
                ),
            )
    except Exception:
        # Gracefully ignore if table is absent in partial dev databases
        pass


async def transcribe_audio_bytes(*, data: bytes, filename: str, content_type: str, language: str) -> Dict[str, Any]:
    """Transcribe speech using Groq/OpenAI Whisper API (local test stub only in non-prod local mode)."""
    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    is_prod = load_settings().env == "production"

    if ai_mode == "local" and not is_prod:
        return {
            "transcript": (
                "الألم ما زال مستمراً في المساء ولكن شدته أقل."
                if language == "ar"
                else "The pain is still there at night"
            ),
            "language": language,
            "duration_seconds": 3.1,
        }

    settings = load_settings()
    api_key = settings.llm_api_key.get_secret_value() or (os.getenv("OPENAI_API_KEY") or "").strip()
    if not api_key:
        raise AppError(503, "AI_UNAVAILABLE", "Speech-to-text provider API key is not configured")

    base_url = (
        settings.llm_base_url
        if settings.llm_api_key.get_secret_value()
        else "https://api.openai.com/v1"
    ).rstrip("/")
    stt_model = (os.getenv("STT_MODEL") or ("whisper-large-v3-turbo" if "groq.com" in base_url else "whisper-1")).strip()

    try:
        async with httpx.AsyncClient(timeout=45.0) as client:
            resp = await client.post(
                f"{base_url}/audio/transcriptions",
                headers={"Authorization": f"Bearer {api_key}"},
                files={"file": (filename, data, content_type or "audio/wav")},
                data={"model": stt_model, "language": language, "response_format": "verbose_json"},
            )
    except httpx.TimeoutException as exc:
        raise AppError(504, "TIMEOUT", "Speech-to-text request timed out") from exc
    except httpx.RequestError as exc:
        raise AppError(503, "AI_UNAVAILABLE", "Speech-to-text service is unreachable") from exc

    if resp.status_code >= 400:
        raise AppError(503, "AI_UNAVAILABLE", f"Speech-to-text provider error (HTTP {resp.status_code})")

    payload = resp.json()
    transcript = (payload.get("text") or "").strip()
    if not transcript:
        raise AppError(502, "AI_INVALID_OUTPUT", "Speech-to-text returned empty transcript")
    return {
        "transcript": transcript,
        "language": language,
        "duration_seconds": float(payload.get("duration") or 0.0),
    }
