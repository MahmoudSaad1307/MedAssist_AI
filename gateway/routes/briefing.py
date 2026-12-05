from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Request

from clients.ollama_client import generate_llm_completion
from clients.tts_engine import format_bilingual_medicine_transcript, synthesize_speech
from core.deps import roles
from core.errors import AppError
from core.ownership import require_own_doctor
from core.time import now_cairo_iso, today_cairo_str
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository

router = APIRouter(prefix="/api/doctor", tags=["Daily Doctor Briefing (P5)"])


def _real_urgent_alerts(doctor_id: str) -> List[Dict[str, Any]]:
    open_alerts = ClinicRepository.list_alerts(status="open")
    relevant = [
        alt
        for alt in open_alerts
        if not alt.get("doctor_id") or alt.get("doctor_id") == doctor_id
    ]
    out: List[Dict[str, Any]] = []
    for alt in relevant[:10]:
        out.append(
            {
                "alert_id": alt["alert_id"],
                "patient_id": alt["patient_id"],
                "patient_name": alt.get("patient_name") or alt["patient_id"],
                "severity": "high" if alt.get("priority") == "urgent" else alt.get("priority", "elevated"),
                "message": alt.get("reason_ar") or alt.get("reason_en") or "",
            }
        )
    return out


async def generate_briefing_for_doctor(doctor_id: str, language: str = "ar") -> Dict[str, Any]:
    if language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    facts = StoreRepository.get_doctor_briefing_facts(doctor_id)
    today_str = today_cairo_str()
    apts = facts["appointments"]
    pending_count = facts["pending_approvals_count"]
    meds = facts.get("medication_names") or []
    med_phrase = ", ".join(meds[:3]) if meds else ""

    is_arabic = language == "ar"
    if is_arabic:
        med_sentence = f" يرجى مراجعة خطط الأدوية المجدولة ({med_phrase})." if med_phrase else ""
        narrative = (
            f"صباح الخير {facts['doctor']['full_name']}. "
            f"لديك اليوم {len(apts)} مواعيد مجدولة في العيادة، "
            f"وعدد {pending_count} مسودات ذكاء اصطناعي بانتظار المراجعة والاعتماد."
            f"{med_sentence}"
        )
    else:
        med_sentence = f" Please review active medication plans ({med_phrase})." if med_phrase else ""
        narrative = (
            f"Good morning {facts['doctor']['full_name']}. "
            f"You have {len(apts)} scheduled appointments today and "
            f"{pending_count} AI summary drafts awaiting your clinical review."
            f"{med_sentence}"
        )

    llm_res = await generate_llm_completion(
        workflow_id="daily-doctor-briefing",
        prompt_version="briefing_v1",
        system_prompt="You prepare a concise daily briefing for a doctor in the requested language while keeping medicine names in English from structured schedule counts only.",
        user_prompt=f"Doctor ID: {doctor_id}, Appointments: {len(apts)}, Pending Reviews: {pending_count}, Language: {language}",
        response_schema=None,
        temperature=0.1,
    )

    tts_audio = synthesize_speech(text=narrative, language=language, speed=1.0)
    bilingual_transcript = format_bilingual_medicine_transcript(narrative)
    urgent_alerts = _real_urgent_alerts(doctor_id)

    briefing = {
        "briefing_id": f"brf_{today_str}_{doctor_id}_{language}",
        "doctor_id": doctor_id,
        "doctor_name": facts["doctor"]["full_name"],
        "specialty": facts["doctor"]["specialty"],
        "date": today_str,
        "language": language,
        "summary": narrative,
        "audio_url": tts_audio["audio_url"],
        "audio_duration_seconds": tts_audio["duration_seconds"],
        "audio_transcript": bilingual_transcript,
        "appointments_count": len(apts),
        "pending_approvals_count": pending_count,
        "agenda_items": apts,
        "urgent_alerts": urgent_alerts,
        "generated_at": now_cairo_iso(),
    }

    StoreRepository.save_briefing(briefing)
    StoreRepository.write_audit(
        actor="scheduler",
        action="daily_briefing_generated",
        workflow_id="daily-doctor-briefing",
        entity_type="daily_briefing",
        entity_id=briefing["briefing_id"],
        model=llm_res["model"],
        prompt_version="briefing_v1",
    )
    return briefing


@router.get("/briefing")
async def get_daily_briefing(
    request: Request,
    doctor_id: Optional[str] = None,
    language: str = "ar",
    refresh: bool = False,
    user: Dict[str, Any] = Depends(roles("doctor", "admin")),
):
    if user.get("role") == "admin":
        if not doctor_id:
            raise AppError(400, "INVALID_INPUT", "doctor_id query parameter is required")
        target_doctor_id = doctor_id
    else:
        target_doctor_id = user.get("doctor_id") or user["sub"]
        if doctor_id is not None:
            require_own_doctor(request, doctor_id)
            target_doctor_id = doctor_id

    if not refresh:
        cached = StoreRepository.get_cached_briefing(target_doctor_id, today_cairo_str(), language)
        if cached is not None:
            return cached

    return await generate_briefing_for_doctor(doctor_id=target_doctor_id, language=language)
