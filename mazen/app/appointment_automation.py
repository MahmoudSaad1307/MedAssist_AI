"""appointment-automation: understand the request, show free slots, book, cancel, reschedule.

    M1  POST /appointments-parse-intent   "next week in the morning" -> dates (AI; it never books)
    M2  POST /appointments-slots          free slots
    M3  POST /appointments-create         book a slot, schedule the 24-hour reminder
    M4  POST /appointments-list           a patient's appointments
    M5  POST /appointments-cancel         cancel, free the slot, remove the reminder
    M6  POST /appointments-reschedule     move to another slot, move the reminder
"""

from datetime import date, timedelta
from typing import Literal

from fastapi import APIRouter
from psycopg import Connection
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field, ValidationError

from app import db, gateway
from app.allowed_values import AppointmentStatus, Id, Language, TimeOfDay
from app.errors import AppError
from app.patients import require_doctor, require_patient
from app.reminder_format_router import build_reminder
from app.timeutil import clock_text, day_text, now, part_of_day, start_of, to_text

router = APIRouter()

MAX_RANGE_DAYS = 14
REMINDER_BEFORE_VISIT = timedelta(hours=24)


# ---------- Shapes (exactly the fields in api-contract.md Part 3) ----------


class SlotsRequest(BaseModel):
    date_from: date
    date_to: date
    time_of_day: TimeOfDay | None = None  # missing or null means "any"
    doctor_id: str | None = None


class Slot(BaseModel):
    slot_id: str
    doctor_id: str
    doctor_name: str
    start: str
    end: str


class SlotList(BaseModel):
    items: list[Slot]
    total: int


class BookRequest(BaseModel):
    patient_id: Id
    slot_id: Id
    reason_text: str | None = None


class Appointment(BaseModel):
    appointment_id: str
    patient_id: str
    doctor_id: str
    doctor_name: str
    start: str
    end: str
    status: AppointmentStatus
    reminder_at: str


class ListRequest(BaseModel):
    patient_id: Id
    status: AppointmentStatus | None = None


class AppointmentList(BaseModel):
    items: list[Appointment]
    total: int


class CancelRequest(BaseModel):
    appointment_id: Id
    patient_id: Id


class Cancelled(BaseModel):
    appointment_id: str
    status: AppointmentStatus


class RescheduleRequest(BaseModel):
    appointment_id: Id
    patient_id: Id
    new_slot_id: Id


class IntentRequest(BaseModel):
    patient_id: Id
    text: str = Field(min_length=1, max_length=300)
    language: Language
    today: date


class Intent(BaseModel):
    action: Literal["book"]
    date_from: str
    date_to: str
    time_of_day: TimeOfDay
    doctor_id: str | None
    specialty: str | None


MissingInfo = Literal["time_of_day", "doctor"]


class FollowUp(BaseModel):
    """⚠ Not in the contract yet: a new optional field (a safe change, contract Part 8).

    What the patient didn't tell us, and one question asking for it. The page can show the question,
    add the patient's answer to the original text and call M1 again, or skip it and go on."""

    missing: list[MissingInfo]
    question: str


class IntentResult(BaseModel):
    intent: Intent
    summary_text: str
    confidence: float
    follow_up: FollowUp | None = None  # None: nothing is missing


# ---------- Database helpers ----------

APPOINTMENT_SELECT = """
    SELECT a.appointment_id, a.patient_id, a.doctor_id, d.doctor_name,
           s.start_at, s.end_at, a.status, a.reminder_at
    FROM appointments a
    JOIN doctor_slots s ON s.slot_id = a.slot_id
    JOIN doctors d ON d.doctor_id = a.doctor_id
"""


def appointment_response(row: dict) -> dict:
    return {
        "appointment_id": row["appointment_id"],
        "patient_id": row["patient_id"],
        "doctor_id": row["doctor_id"],
        "doctor_name": row["doctor_name"],
        "start": to_text(row["start_at"]),
        "end": to_text(row["end_at"]),
        "status": row["status"],
        "reminder_at": to_text(row["reminder_at"]),
    }


def load_appointment(appointment_id: str) -> dict:
    return appointment_response(db.query_one(APPOINTMENT_SELECT + " WHERE a.appointment_id = %s", [appointment_id]))


def find_patient_appointment(appointment_id: str, patient_id: str) -> dict:
    """An appointment of another patient counts as not found (contract M5 and M6)."""
    row = db.query_one(
        APPOINTMENT_SELECT + " WHERE a.appointment_id = %s AND a.patient_id = %s",
        [appointment_id, patient_id],
    )
    if row is None:
        raise AppError(404, "APPOINTMENT_NOT_FOUND", "Appointment not found")
    return row


def can_be_changed(appointment: dict) -> bool:
    """Only booked appointments in the future can be cancelled or moved."""
    return appointment["status"] == "booked" and appointment["start_at"] > now()


def find_slot(slot_id: str) -> dict:
    slot = db.query_one(
        """SELECT s.slot_id, s.doctor_id, d.doctor_name, s.start_at, s.end_at
           FROM doctor_slots s JOIN doctors d ON d.doctor_id = s.doctor_id
           WHERE s.slot_id = %s""",
        [slot_id],
    )
    if slot is None:
        raise AppError(404, "SLOT_NOT_FOUND", "Slot not found")
    return slot


def find_bookable_slot(slot_id: str) -> dict:
    """The slot to book (M3) or move to (M6). One that has already started can't be chosen.

    M2 never offers such a slot, so the page had an old list. Without this check the visit job would mark the
    visit completed and send a check-in for a visit that never happened. The contract has no code for it
    (SLOT_TAKEN is only for "someone else booked it first"), so it is a wrong value: 400 INVALID_INPUT (2.4).
    """
    slot = find_slot(slot_id)
    if slot["start_at"] <= now():
        raise AppError(400, "INVALID_INPUT", "Invalid input", ["slot_id: this slot has already started"])
    return slot


def schedule_visit_reminder(conn: Connection, appointment_id: str, patient_id: str, slot: dict) -> None:
    build_reminder(
        conn,
        patient_id,
        "appointment",
        appointment_id,
        slot["start_at"] - REMINDER_BEFORE_VISIT,
        {"doctor_name": slot["doctor_name"], "date": day_text(slot["start_at"]), "time": clock_text(slot["start_at"])},
    )


def remove_visit_reminder(conn: Connection, appointment_id: str) -> None:
    """There is no 'cancelled' reminder status (contract 2.6), so a reminder not yet answered is removed."""
    conn.execute(
        """DELETE FROM reminders
           WHERE type = 'appointment' AND source_id = %s AND status IN ('pending', 'sent', 'snoozed')""",
        [appointment_id],
    )


# ---------- M2: free slots ----------


@router.post("/appointments-slots", response_model=SlotList)
def list_free_slots(request: SlotsRequest):
    if request.date_to < request.date_from or (request.date_to - request.date_from).days > MAX_RANGE_DAYS:
        raise AppError(400, "INVALID_DATE_RANGE", "date_to must not be before date_from, and the range is at most 14 days")
    if request.doctor_id is not None:
        require_doctor(request.doctor_id)

    rows = db.query(
        """SELECT s.slot_id, s.doctor_id, d.doctor_name, s.start_at, s.end_at
           FROM doctor_slots s JOIN doctors d ON d.doctor_id = s.doctor_id
           WHERE s.start_at >= %(from)s AND s.start_at < %(until)s
             AND s.start_at > now()
             AND (%(doctor_id)s::text IS NULL OR s.doctor_id = %(doctor_id)s)
             AND NOT EXISTS (SELECT 1 FROM appointments a
                             WHERE a.slot_id = s.slot_id AND a.status IN ('booked', 'completed'))
           ORDER BY s.start_at, s.doctor_id""",
        {
            "from": start_of(request.date_from),
            "until": start_of(request.date_to + timedelta(days=1)),
            "doctor_id": request.doctor_id,
        },
    )
    wanted = request.time_of_day or "any"
    items = [
        {
            "slot_id": row["slot_id"],
            "doctor_id": row["doctor_id"],
            "doctor_name": row["doctor_name"],
            "start": to_text(row["start_at"]),
            "end": to_text(row["end_at"]),
        }
        for row in rows
        if wanted == "any" or part_of_day(row["start_at"]) == wanted
    ]
    return {"items": items, "total": len(items)}  # no free slots is not an error


# ---------- M3: book ----------


@router.post("/appointments-create", status_code=201, response_model=Appointment)
def book_appointment(request: BookRequest):
    require_patient(request.patient_id)
    slot = find_bookable_slot(request.slot_id)
    try:
        with db.transaction() as conn:
            appointment_id = conn.execute(
                """INSERT INTO appointments (patient_id, doctor_id, slot_id, reason_text, reminder_at)
                   VALUES (%s, %s, %s, %s, %s)
                   RETURNING appointment_id""",
                [
                    request.patient_id,
                    slot["doctor_id"],
                    slot["slot_id"],
                    request.reason_text,
                    slot["start_at"] - REMINDER_BEFORE_VISIT,
                ],
            ).fetchone()["appointment_id"]
            schedule_visit_reminder(conn, appointment_id, request.patient_id, slot)
    except UniqueViolation:  # the database allows one booking per slot
        raise AppError(409, "SLOT_TAKEN", "Slot already taken") from None

    gateway.audit(request.patient_id, "appointment_booked", "appointments-create", "appointment", appointment_id)
    return load_appointment(appointment_id)


# ---------- M4: list ----------


@router.post("/appointments-list", response_model=AppointmentList)
def list_appointments(request: ListRequest):
    require_patient(request.patient_id)
    rows = db.query(
        APPOINTMENT_SELECT
        + """ WHERE a.patient_id = %(patient_id)s
              AND (%(status)s::text IS NULL OR a.status = %(status)s)
              ORDER BY s.start_at""",
        {"patient_id": request.patient_id, "status": request.status},
    )
    items = [appointment_response(row) for row in rows]
    return {"items": items, "total": len(items)}


# ---------- M5: cancel ----------


@router.post("/appointments-cancel", response_model=Cancelled)
def cancel_appointment(request: CancelRequest):
    appointment = find_patient_appointment(request.appointment_id, request.patient_id)
    if appointment["status"] == "cancelled":
        raise AppError(409, "ALREADY_CANCELLED", "Appointment already cancelled")
    if not can_be_changed(appointment):
        raise AppError(409, "APPOINTMENT_NOT_EDITABLE", "Appointment can no longer be changed")

    with db.transaction() as conn:
        # A cancelled booking no longer holds its slot, so the slot is free again.
        conn.execute("UPDATE appointments SET status = 'cancelled' WHERE appointment_id = %s", [request.appointment_id])
        remove_visit_reminder(conn, request.appointment_id)

    gateway.audit(request.patient_id, "appointment_cancelled", "appointments-cancel", "appointment", request.appointment_id)
    return {"appointment_id": request.appointment_id, "status": "cancelled"}


# ---------- M6: reschedule ----------


@router.post("/appointments-reschedule", response_model=Appointment)
def reschedule_appointment(request: RescheduleRequest):
    appointment = find_patient_appointment(request.appointment_id, request.patient_id)
    if not can_be_changed(appointment):
        raise AppError(409, "APPOINTMENT_NOT_EDITABLE", "Appointment can no longer be changed")
    new_slot = find_bookable_slot(request.new_slot_id)

    try:
        with db.transaction() as conn:
            conn.execute(
                "UPDATE appointments SET slot_id = %s, doctor_id = %s, reminder_at = %s WHERE appointment_id = %s",
                [
                    new_slot["slot_id"],
                    new_slot["doctor_id"],
                    new_slot["start_at"] - REMINDER_BEFORE_VISIT,
                    request.appointment_id,
                ],
            )
            remove_visit_reminder(conn, request.appointment_id)
            schedule_visit_reminder(conn, request.appointment_id, request.patient_id, new_slot)
    except UniqueViolation:
        raise AppError(409, "SLOT_TAKEN", "Slot already taken") from None

    gateway.audit(request.patient_id, "appointment_rescheduled", "appointments-reschedule", "appointment", request.appointment_id)
    return load_appointment(request.appointment_id)


# ---------- M1: understand a booking request (AI) ----------

INTENT_PROMPT_VERSION = "intent_v2"

INTENT_SYSTEM_PROMPT = """You read a patient's request for a clinic appointment and find when they want to come.
Rules:
- Use only the given text, today's date and the doctor list. Never invent dates the text does not imply.
- Dates are YYYY-MM-DD. "next week" means Monday to Sunday of next week. "tomorrow" is one day.
- If the text gives a time of day but no date, use the next 7 days starting tomorrow.
- time_of_day is morning (before 12:00), afternoon (12:00 to 17:00), evening (after 17:00), or any.
- If the text mentions no date and no time at all, set found to false.
- Set doctor_id only if the text names a doctor from the list, and specialty only if the text names one. Otherwise null.
- confidence is a number from 0 to 1.
- missing lists what the patient did not tell us, in any language or dialect:
  - Add "time_of_day" only if the text gives no time of day and does not say any time is fine
    (like "any time", "أي وقت", "مش فارقة").
  - Add "doctor" only if the text names no doctor or specialty and does not say any doctor is fine
    (like "any doctor", "no preference", "أي دكتور", "أي طبيب", "مش فارق").
  - Otherwise use an empty list.
  - In Arabic, "أي دكتور" and "أي وقت" are answers meaning any doctor or any time is fine, not questions.
- The text may be a request followed by the patient's answers to our questions. Read it all as one request.
- No diagnosis, no prescriptions, no treatment advice."""

INTENT_SCHEMA = {
    "type": "object",
    "properties": {
        "found": {"type": "boolean"},
        "date_from": {"type": ["string", "null"]},
        "date_to": {"type": ["string", "null"]},
        "time_of_day": {"type": "string", "enum": ["morning", "afternoon", "evening", "any"]},
        "doctor_id": {"type": ["string", "null"]},
        "specialty": {"type": ["string", "null"]},
        "confidence": {"type": "number"},
        "missing": {"type": "array", "items": {"type": "string", "enum": ["time_of_day", "doctor"]}},
    },
    "required": ["found", "date_from", "date_to", "time_of_day", "doctor_id", "specialty", "confidence", "missing"],
}


class AiIntent(BaseModel):
    """What we accept back from the AI. Anything else is AI_INVALID_OUTPUT."""

    found: bool
    date_from: date | None
    date_to: date | None
    time_of_day: TimeOfDay
    doctor_id: str | None
    specialty: str | None
    confidence: float = Field(ge=0, le=1)
    missing: list[MissingInfo] = Field(default_factory=list)  # an older gateway may not send it


def understand_request(text: str, today: date, doctors: list[dict]) -> AiIntent:
    """Ask the AI what dates the patient means, and check its answer. Also used by evals/run_evals.py."""
    doctor_list = "; ".join(f"{doctor['doctor_id']} = {doctor['doctor_name']}" for doctor in doctors)
    answer = gateway.llm(
        workflow_id="appointments-parse-intent",
        prompt_version=INTENT_PROMPT_VERSION,
        system_prompt=INTENT_SYSTEM_PROMPT,
        user_prompt=f"Today is {today.isoformat()} ({today:%A}).\nDoctors: {doctor_list}\nText: {text}",
        response_schema=INTENT_SCHEMA,
    )
    try:
        intent = AiIntent.model_validate(answer)
    except ValidationError:
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid") from None

    if not intent.found:
        raise AppError(422, "INTENT_NOT_UNDERSTOOD", "No date or time found in the text")
    if intent.date_from is None or intent.date_to is None or intent.date_from > intent.date_to:
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid")
    if intent.doctor_id not in {doctor["doctor_id"] for doctor in doctors}:
        intent.doctor_id = None  # never pass on a doctor id the AI made up
    return intent


@router.post("/appointments-parse-intent", response_model=IntentResult)
def parse_booking_request(request: IntentRequest):
    doctors = db.query("SELECT doctor_id, doctor_name FROM doctors ORDER BY doctor_id")
    intent = understand_request(request.text, request.today, doctors)
    return {
        "intent": {
            "action": "book",  # always "book" for now; the AI never books by itself
            "date_from": intent.date_from.isoformat(),
            "date_to": intent.date_to.isoformat(),
            "time_of_day": intent.time_of_day,
            "doctor_id": intent.doctor_id,
            "specialty": intent.specialty,
        },
        # Written by our code, not the AI, so the patient never sees unreviewed AI text.
        "summary_text": describe_dates(intent.date_from, intent.date_to, intent.time_of_day, request.language),
        "confidence": intent.confidence,
        "follow_up": follow_up_for(intent, request.language),
    }


# ---------- M1: ask for what the patient left out ----------

# Written by us, not the AI, so the patient only ever sees reviewed wording.
FOLLOW_UP_QUESTIONS = {
    ("time_of_day",): {
        "en": "What time of day suits you best: morning, afternoon or evening?",
        "ar": "ما الوقت المناسب لك: صباحًا، أم بعد الظهر، أم مساءً؟",
    },
    ("doctor",): {
        "en": "Would you like a particular doctor, or is any available doctor fine?",
        "ar": "هل تفضّل طبيبًا معيّنًا، أم يناسبك أي طبيب متاح؟",
    },
    ("time_of_day", "doctor"): {
        "en": "What time of day suits you best (morning, afternoon or evening), and would you like a particular doctor?",
        "ar": "ما الوقت المناسب لك (صباحًا، أو بعد الظهر، أو مساءً)؟ وهل تفضّل طبيبًا معيّنًا؟",
    },
}


def follow_up_for(intent: AiIntent, language: str) -> dict | None:
    """Ask only for what is really still open: the AI's list is checked against what it actually found."""
    missing = []
    if "time_of_day" in intent.missing and intent.time_of_day == "any":
        missing.append("time_of_day")
    if "doctor" in intent.missing and intent.doctor_id is None and intent.specialty is None:
        missing.append("doctor")
    if not missing:
        return None
    return {"missing": missing, "question": FOLLOW_UP_QUESTIONS[tuple(missing)][language]}


WEEKDAYS = {
    "en": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
    "ar": ["الاثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت", "الأحد"],
}
MONTHS = {
    "en": ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"],
    "ar": ["يناير", "فبراير", "مارس", "أبريل", "مايو", "يونيو", "يوليو", "أغسطس", "سبتمبر", "أكتوبر", "نوفمبر", "ديسمبر"],
}
TIMES_OF_DAY = {
    "en": {"morning": "morning", "afternoon": "afternoon", "evening": "evening", "any": "any time"},
    "ar": {"morning": "صباحًا", "afternoon": "بعد الظهر", "evening": "مساءً", "any": "أي وقت"},
}
WORDS = {"en": {"to": "to", "comma": ","}, "ar": {"to": "إلى", "comma": "،"}}


def describe_dates(date_from: date, date_to: date, time_of_day: str, language: str) -> str:
    """'Mon 9 Nov to Sun 15 Nov, morning' or 'الاثنين 9 نوفمبر إلى الأحد 15 نوفمبر، صباحًا'."""

    def one_day(day: date) -> str:
        return f"{WEEKDAYS[language][day.weekday()]} {day.day} {MONTHS[language][day.month - 1]}"

    dates = one_day(date_from)
    if date_to != date_from:
        dates += f" {WORDS[language]['to']} {one_day(date_to)}"
    return f"{dates}{WORDS[language]['comma']} {TIMES_OF_DAY[language][time_of_day]}"
