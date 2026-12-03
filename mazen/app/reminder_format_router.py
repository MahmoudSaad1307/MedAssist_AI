"""reminder-format-router: decides how every reminder looks, from the patient's preferences.

    M7  POST /preferences-get      the patient's reminder preferences (or the defaults)
    M8  POST /preferences-update   save new preferences

    build_reminder()       creates a reminder in the patient's format: text, visual card or audio
    fill_missing_audio()   job: retries text to speech for audio reminders that have no audio yet
"""

from datetime import datetime

from fastapi import APIRouter
from psycopg import Connection
from pydantic import BaseModel, Field, field_validator

from app import db, gateway
from app.allowed_values import ClockTime, Id, Language, ReminderFormat
from app.patients import require_patient
from app.timeutil import to_text

router = APIRouter()

DEFAULT_PREFERENCES = {"format": "text", "times": ["09:00"], "language": "en", "updated_at": None}

# The lock screen never shows a drug, condition or result (api-contract.md 2.7).
LOCK_SCREEN_TEXT = {"en": "You have a reminder in MedAssist", "ar": "لديك تذكير في MedAssist"}

ICONS = {"appointment": "calendar", "medication": "pill", "followup": "clipboard"}

# Which buttons the page shows for each reminder type (contract M9).
ACTIONS = {"appointment": ["confirm", "dismiss"], "medication": ["taken", "snooze"], "followup": ["dismiss"]}

# Title and body for each type and language. {placeholders} come from the reminder's details.
TEMPLATES = {
    "appointment": {
        "en": ("Appointment reminder", "You have an appointment with {doctor_name} on {date} at {time}."),
        "ar": ("تذكير بموعد", "لديك موعد مع {doctor_name_ar} يوم {date} الساعة {time}."),
    },
    "medication": {
        "en": ("Time for your medication", "Take {medication_name} {dose}."),
        "ar": ("حان وقت دوائك", "تناول {medication_name} {dose}."),
    },
    # Names the doctor and the visit, so the patient can tell several open check-ins apart.
    "followup": {
        "en": ("How are you feeling?", "{doctor_name} would like a short check-in after your visit on {date}."),
        "ar": ("كيف حالك؟", "يود {doctor_name_ar} متابعة قصيرة بعد زيارتك يوم {date}."),
    },
    # Still type "followup": the one extra reminder for a check-in nobody has answered yet (follow_up_automation.py).
    "followup_again": {
        "en": ("Your check-in is still open", "Your doctor would still like to hear how you are. Please answer by {date}."),
        "ar": ("المتابعة ما زالت مفتوحة", "ما زال طبيبك يود معرفة حالك. من فضلك أجب حتى يوم {date}."),
    },
}


# ---------- M7 and M8: preferences ----------


class PatientRequest(BaseModel):
    patient_id: Id


class SavePreferencesRequest(BaseModel):
    patient_id: Id
    format: ReminderFormat
    times: list[ClockTime] = Field(min_length=1, max_length=6)
    language: Language

    @field_validator("times")
    @classmethod
    def no_repeated_times(cls, times: list[str]) -> list[str]:
        if len(set(times)) != len(times):
            raise ValueError("times must not repeat")
        return sorted(times)


class Preferences(BaseModel):
    patient_id: str
    format: ReminderFormat
    times: list[str]
    language: Language
    updated_at: str | None


def get_preferences(patient_id: str) -> dict:
    """The saved preferences, or the contract defaults when the patient never saved any."""
    row = db.query_one(
        "SELECT format, times, language, updated_at FROM patient_preferences WHERE patient_id = %s",
        [patient_id],
    )
    if row is None:
        return dict(DEFAULT_PREFERENCES)
    return {**row, "updated_at": to_text(row["updated_at"])}


@router.post("/preferences-get", response_model=Preferences)
def get_reminder_preferences(request: PatientRequest):
    require_patient(request.patient_id)
    return {"patient_id": request.patient_id, **get_preferences(request.patient_id)}


@router.post("/preferences-update", response_model=Preferences)
def save_reminder_preferences(request: SavePreferencesRequest):
    require_patient(request.patient_id)
    db.execute(
        """INSERT INTO patient_preferences (patient_id, format, times, language, updated_at)
           VALUES (%(patient_id)s, %(format)s, %(times)s, %(language)s, now())
           ON CONFLICT (patient_id) DO UPDATE
           SET format = %(format)s, times = %(times)s, language = %(language)s, updated_at = now()""",
        request.model_dump(),
    )
    return {"patient_id": request.patient_id, **get_preferences(request.patient_id)}


# ---------- Building reminders ----------


def build_reminder(
    conn: Connection,
    patient_id: str,
    reminder_type: str,
    source_id: str,
    scheduled_at: datetime,
    details: dict,
    template: str | None = None,
) -> None:
    """Create one reminder in the patient's chosen format.

    The format is fixed now, when the reminder is created (contract M9: "the patient's chosen format
    at the time the reminder was created"). Creating the same reminder twice does nothing.
    template picks other wording for the same type (default: the type's own); the type itself never changes.
    """
    preferences = get_preferences(patient_id)
    language = preferences["language"]
    title_template, body_template = TEMPLATES[template or reminder_type][language]
    title = title_template.format(**details)
    body_text = body_template.format(**details)

    audio_url = None
    transcript = None
    if preferences["format"] == "audio":
        # Exactly what the audio says, shown next to the player. No extra "." after a title ending in "?".
        separator = " " if title.endswith(("?", "؟", ".", "!")) else ". "
        transcript = f"{title}{separator}{body_text}"
        audio_url = gateway.tts(transcript, language)  # None if text to speech is down; a job retries it

    conn.execute(
        """INSERT INTO reminders (patient_id, type, source_id, format, language, scheduled_at,
                                  title, body_text, icon, audio_url, audio_transcript)
           VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
           ON CONFLICT (type, source_id, scheduled_at) DO NOTHING""",
        [
            patient_id,
            reminder_type,
            source_id,
            preferences["format"],
            language,
            scheduled_at,
            title,
            body_text,
            ICONS[reminder_type],
            audio_url,
            transcript,
        ],
    )


def reminder_response(row: dict) -> dict:
    """One reminder in the contract's M9 shape."""
    handled = row["status"] in ("acknowledged", "dismissed")
    return {
        "reminder_id": row["reminder_id"],
        "type": row["type"],
        # Contract 0.3: the check-in (fu_...) or appointment (apt_...) it is about, so the page can open the check-in.
        # Medication ids are this service's stand-ins, so they stay out of the contract.
        "source_id": None if row["type"] == "medication" else row["source_id"],
        "format": row["format"],
        "scheduled_at": to_text(row["scheduled_at"]),
        "status": row["status"],
        "lock_screen_text": LOCK_SCREEN_TEXT[row["language"]],
        "title": row["title"],
        "body_text": row["body_text"],
        "icon": row["icon"],
        "audio": {
            "url": row["audio_url"],  # only filled for audio reminders
            "transcript": row["audio_transcript"] if row["audio_url"] else None,
        },
        "actions": [] if handled else ACTIONS[row["type"]],  # no buttons once the patient answered
    }


def fill_missing_audio() -> None:
    """Job: an audio reminder whose text to speech failed gets another try before it is sent."""
    waiting = db.query(
        """SELECT reminder_id, language, audio_transcript FROM reminders
           WHERE format = 'audio' AND audio_url IS NULL AND status IN ('pending', 'snoozed')"""
    )
    for reminder in waiting:
        audio_url = gateway.tts(reminder["audio_transcript"], reminder["language"])
        if audio_url:
            db.execute(
                "UPDATE reminders SET audio_url = %s WHERE reminder_id = %s",
                [audio_url, reminder["reminder_id"]],
            )
