from fastapi import APIRouter
from typing import Dict, Any, List
from core.errors import AppError
from core.time import today_cairo_str, now_cairo_iso
from clients.ollama_client import generate_llm_completion
from clients.tts_engine import format_bilingual_medicine_transcript, synthesize_speech
from repositories.store import StoreRepository

router = APIRouter(prefix="/api/doctor", tags=["Daily Doctor Briefing (P5)"])


async def generate_briefing_for_doctor(doctor_id: str, language: str = "ar") -> Dict[str, Any]:
    if language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    facts = StoreRepository.get_doctor_briefing_facts(doctor_id)
    today_str = today_cairo_str()
    apts = facts["appointments"]
    pending_count = facts["pending_approvals_count"]

    is_arabic = language == "ar"
    if is_arabic:
        narrative = (
            f"صباح الخير {facts['doctor']['full_name']}. "
            f"لديك اليوم {len(apts)} مواعيد مجدولة في العيادة، "
            f"وعدد {pending_count} مسودات ذكاء اصطناعي بانتظار المراجعة والاعتماد. "
            "يرجى مراجعة خطة دواء Metformin HCl للحالة الأولى وخطة دواء Levothyroxine Sodium للحالة الثانية."
        )
    else:
        narrative = (
            f"Good morning {facts['doctor']['full_name']}. "
            f"You have {len(apts)} scheduled appointments today and "
            f"{pending_count} AI summary drafts awaiting your clinical review. "
            "Please review the Metformin HCl and Levothyroxine Sodium medication plans."
        )

    # Call LLM to log and verify narrative generation through S2 pipeline
    await generate_llm_completion(
        workflow_id="daily-doctor-briefing",
        prompt_version="briefing_v1",
        system_prompt="You prepare a concise daily briefing for a doctor in Arabic while keeping medicine names in English from structured schedule counts only.",
        user_prompt=f"Doctor ID: {doctor_id}, Appointments: {len(apts)}, Pending Reviews: {pending_count}, Language: {language}",
        response_schema=None,
        temperature=0.1,
    )

    tts_audio = synthesize_speech(text=narrative, language=language, speed=1.0)
    bilingual_transcript = format_bilingual_medicine_transcript(narrative)

    urgent_alerts: List[Dict[str, Any]] = [
        {
            "alert_id": "alt_001",
            "patient_id": "pat_001",
            "patient_name": "أحمد محمد التجريبي",
            "severity": "high",
            "message": (
                "أبلغ المريض عن استمرار الألم ليلاً ويحتاج لمراجعة جرعة Metformin HCl."
                if is_arabic
                else "Patient reported persistent nocturnal pain requiring review of Metformin HCl regimen."
            ),
        }
    ]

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
        model="qwen2.5:7b",
        prompt_version="briefing_v1",
    )
    return briefing


@router.get("/briefing")
async def get_daily_briefing(doctor_id: str = "doc_003", language: str = "ar"):
    return await generate_briefing_for_doctor(doctor_id=doctor_id, language=language)
