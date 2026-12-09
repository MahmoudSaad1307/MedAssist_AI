"""appointment-automation: understand the request, show free slots, book, cancel, reschedule.

    M1  POST /appointments-parse-intent   "next week in the morning" -> dates (AI; it never books)
    M2  POST /appointments-slots          free slots
    M3  POST /appointments-create         book a slot, schedule the 24-hour reminder
    M4  POST /appointments-list           a patient's appointments
    M5  POST /appointments-cancel         cancel, free the slot, remove the reminder
    M6  POST /appointments-reschedule     move to another slot, move the reminder
"""

import re
from datetime import date, time, timedelta
from typing import Literal

from fastapi import APIRouter
from psycopg import Connection
from psycopg.errors import UniqueViolation
from pydantic import BaseModel, Field, ValidationError, field_validator

from app import db, gateway
from app.allowed_values import AppointmentStatus, Id, Language, TimeOfDay
from app.doctors import SPECIALTIES, bookable_doctors
from app.errors import AppError
from app.follow_up_automation import reconcile_for_patient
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


class IntentResult(BaseModel):
    """Exactly the contract's fields. (An extra follow_up question was tried; Mahmoud kept the contract as is.)"""

    intent: Intent
    summary_text: str
    confidence: float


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
        """SELECT s.slot_id, s.doctor_id, d.doctor_name, d.doctor_name_ar, s.start_at, s.end_at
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
        {
            "doctor_name": slot["doctor_name"],
            "doctor_name_ar": slot["doctor_name_ar"] or slot["doctor_name"],  # Arabic reminders name the doctor in Arabic
            "date": day_text(slot["start_at"]),
            "time": clock_text(slot["start_at"]),
        },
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
    reconcile_for_patient(request.patient_id)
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
    if new_slot["start_at"] <= appointment["start_at"]:
        # A visit only moves later (Mazen, 2026-12-03). The contract has no code for it, so like a slot that has
        # already started it is a wrong value: 400 INVALID_INPUT (2.4). The booking page only offers later times.
        raise AppError(400, "INVALID_INPUT", "Invalid input", ["new_slot_id: the new time must be later than the visit"])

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

INTENT_PROMPT_VERSION = "intent_v6"

ASAP_DAYS = 7  # "as soon as possible" with no dates: today and the 6 days after it
TIME_ONLY_DAYS = 7  # a time of day but no date: the 7 days starting tomorrow (the same rule the AI is given)
SATURDAY = 5  # date.weekday() counts from Monday = 0


def next_week(today: date) -> tuple[date, date]:
    """Saturday to Friday of next week: the week starts on Saturday, as in Egypt.

    On a Saturday, that is the Saturday after; on a Friday, it starts tomorrow. The contract's M1 example shows
    Monday to Sunday (9 to 15 Nov from 4 Nov); M1 answers Saturday 7 to Friday 13 Nov for it since 2026-12-03.
    """
    saturday = today + timedelta(days=(SATURDAY - today.weekday()) % 7 or 7)
    return saturday, saturday + timedelta(days=6)


INTENT_SYSTEM_PROMPT = """You read a patient's request for a clinic appointment and find when they want to come.
The text may be in English or Arabic, in any dialect.
Rules:
- Use only the given text, today's date, the doctor list and the specialty list. Never invent dates the text does not imply.
- Dates are YYYY-MM-DD. A week starts on Saturday: "next week" means Saturday to Friday of next week.
  "tomorrow" is one day.
- If the text gives a time of day or an exact time but no date, use the next 7 days starting tomorrow.
  A time of day alone (like "in the morning") is enough: found is true.
- time_of_day is morning (before 12:00), afternoon (12:00 to 17:00), evening (after 17:00), or any.
- clock_time is the exact time the patient asked for, as HH:MM in 24 hours ("at 4pm" is "16:00",
  "الساعة 10 الصبح" is "10:00"). Without am or pm, use the time within clinic hours, 09:00 to 20:00
  ("at 4" is "16:00", "at 10" is "10:00"). If the text gives no exact time, use null.
- whole_next_week is true if the patient wants any day of next week ("next week", "any day next week",
  "الأسبوع الجاي", "الأسبوع القادم"), and false for one day in it ("next Monday", "الاثنين الجاي").
- as_soon_as_possible is true if the patient wants the earliest appointment they can get
  (like "as soon as possible", "earliest", "first available", "أقرب موعد", "في أسرع وقت", "أول ميعاد فاضي").
  Then leave date_from and date_to null unless the text also gives dates.
- Set found to false only if the text gives no date, no time of day, no exact time and does not ask for the
  earliest appointment.
- doctor_named is true if the text names a specific doctor (a person's name), even one who is not in the list.
- Set doctor_id only if the text names a doctor from the list, in English or Arabic. Otherwise null.
- specialty: if the text asks for a kind of doctor (like "cardiologist", "heart doctor", "دكتور قلب", "دكتور أطفال"),
  use that specialty's name exactly as in the specialty list, or a short English name if it is not in the list.
  Otherwise null. Never choose a specialty from symptoms or illnesses.
- confidence is a number from 0 to 1.
- No diagnosis, no prescriptions, no treatment advice."""

INTENT_SCHEMA = {
    "type": "object",
    "properties": {
        "found": {"type": "boolean"},
        "date_from": {"type": ["string", "null"]},
        "date_to": {"type": ["string", "null"]},
        "time_of_day": {"type": "string", "enum": ["morning", "afternoon", "evening", "any"]},
        "clock_time": {"type": ["string", "null"]},
        "as_soon_as_possible": {"type": "boolean"},
        "whole_next_week": {"type": "boolean"},
        "doctor_named": {"type": "boolean"},
        "doctor_id": {"type": ["string", "null"]},
        "specialty": {"type": ["string", "null"]},
        "confidence": {"type": "number"},
    },
    "required": [
        "found", "date_from", "date_to", "time_of_day", "clock_time", "as_soon_as_possible", "whole_next_week",
        "doctor_named", "doctor_id", "specialty", "confidence",
    ],
}

CLOCK_TIME = re.compile(r"([01]?\d|2[0-3]):([0-5]\d)")


class AiIntent(BaseModel):
    """What we accept back from the AI. Anything else is AI_INVALID_OUTPUT.
    The fields after confidence have defaults, so an answer to an older prompt still works."""

    found: bool
    date_from: date | None
    date_to: date | None
    time_of_day: TimeOfDay
    doctor_id: str | None
    specialty: str | None
    confidence: float = Field(ge=0, le=1)
    clock_time: str | None = None  # "16:00"
    as_soon_as_possible: bool = False
    whole_next_week: bool = False
    doctor_named: bool = False

    @field_validator("clock_time")
    @classmethod
    def exact_time_or_nothing(cls, value: str | None) -> str | None:
        """A time we can't read is dropped instead of failing: the dates are still right."""
        match = CLOCK_TIME.fullmatch((value or "").strip())
        return f"{int(match[1]):02d}:{match[2]}" if match else None


def offered_specialties(doctors: list[dict]) -> list[str]:
    """The specialties of the doctors patients can book, in the clinic's order, then any other a team doctor has."""
    known = [name for name in SPECIALTIES if any(doctor.get("specialty") == name for doctor in doctors)]
    others = sorted({doctor["specialty"] for doctor in doctors if doctor.get("specialty") and doctor["specialty"] not in SPECIALTIES})
    return known + others


def intent_prompt(text: str, today: date, doctors: list[dict]) -> str:
    """Only the text, today's date and the clinic's doctors: never the patient's id or name."""
    doctor_list = "; ".join(
        f"{doctor['doctor_id']} = {doctor['doctor_name']} / {doctor.get('doctor_name_ar') or doctor['doctor_name']}"
        f" ({doctor.get('specialty') or 'no specialty'})"
        for doctor in doctors
    )
    return (
        f"Today is {today.isoformat()} ({today:%A}).\n"
        f"Doctors: {doctor_list}\n"
        f"Specialties: {'; '.join(offered_specialties(doctors))}\n"
        f"Text: {text}"
    )


def understand_request(text: str, today: date, doctors: list[dict]) -> AiIntent:
    """Ask the AI what the patient means, and check its answer. Also used by evals/run_evals.py."""
    answer = gateway.llm(
        workflow_id="appointments-parse-intent",
        prompt_version=INTENT_PROMPT_VERSION,
        system_prompt=INTENT_SYSTEM_PROMPT,
        user_prompt=intent_prompt(text, today, doctors),
        response_schema=INTENT_SCHEMA,
    )
    try:
        intent = AiIntent.model_validate(answer)
    except ValidationError:
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid") from None

    has_time = intent.time_of_day != "any" or intent.clock_time is not None
    if not (intent.found or intent.as_soon_as_possible or intent.whole_next_week or has_time):
        raise AppError(422, "INTENT_NOT_UNDERSTOOD", "No date or time found in the text")
    if intent.whole_next_week:
        # Our code sets these dates, not the AI, so they don't depend on how the model counts a week.
        intent.date_from, intent.date_to = next_week(today)
    elif intent.date_from is None and intent.date_to is None:
        # Our code picks these dates, not the AI, so they don't depend on how the model reads its rules.
        if intent.as_soon_as_possible:  # M2 lists the earliest slots first
            intent.date_from, intent.date_to = today, today + timedelta(days=ASAP_DAYS - 1)
        elif has_time:
            intent.date_from, intent.date_to = today + timedelta(days=1), today + timedelta(days=TIME_ONLY_DAYS)
    if intent.date_from is None or intent.date_to is None or intent.date_from > intent.date_to:
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid")
    if intent.clock_time:  # "at 4pm" must also be "afternoon", whatever the AI said
        intent.time_of_day = part_of_day(time.fromisoformat(intent.clock_time))
    if intent.doctor_id not in {doctor["doctor_id"] for doctor in doctors}:
        intent.doctor_id = None  # never pass on a doctor id the AI made up
    return intent


def letters(text: str) -> str:
    return "".join(character for character in text.lower() if character.isalpha())


def clinic_specialty(asked: str | None, doctors: list[dict]) -> tuple[str | None, bool]:
    """The clinic's name for the specialty the patient asked for, and whether they asked for one nobody here has.

    "cardiology" or "Endocrinology" still find "Cardiology" and "Endocrinology & Diabetes".
    """
    wanted = letters(asked or "")
    if not wanted:
        return None, False
    for name in offered_specialties(doctors):
        known = letters(name)
        if known == wanted or (len(wanted) >= 6 and (known.startswith(wanted) or wanted.startswith(known))):
            return name, False
    return None, True


def no_day_given(intent: AiIntent, today: date) -> bool:
    """The text named no day, date or week, so any of the next 7 days is searched (a time only, or "within a week")."""
    next_7_days = (today + timedelta(days=1), today + timedelta(days=TIME_ONLY_DAYS))
    return (
        not intent.whole_next_week  # on a Friday, next week is also the next 7 days
        and not intent.as_soon_as_possible
        and (intent.date_from, intent.date_to) == next_7_days
    )


def intent_result(text: str, today: date, language: str, doctors: list[dict]) -> dict:
    """The whole M1 answer, with only the contract's fields. Also used by evals/run_evals.py."""
    intent = understand_request(text, today, doctors)
    doctor = next((doctor for doctor in doctors if doctor["doctor_id"] == intent.doctor_id), None)
    specialty, specialty_not_offered = clinic_specialty(intent.specialty, doctors)
    if doctor and specialty == doctor.get("specialty"):
        # The AI may add the named doctor's own specialty from the list, but the contract sends a specialty only if
        # the patient asked for one. The doctor already decides the slots, so nothing is lost.
        specialty = None
    return {
        "intent": {
            "action": "book",  # always "book" for now; the AI never books by itself
            "date_from": intent.date_from.isoformat(),
            "date_to": intent.date_to.isoformat(),
            "time_of_day": intent.time_of_day,
            "doctor_id": intent.doctor_id,
            # Only a specialty a doctor here has; one we don't offer is null and the summary says so.
            "specialty": specialty,
        },
        # Written by our code, not the AI, so the patient never sees unreviewed AI text.
        "summary_text": describe_request(
            intent, doctor, specialty, specialty_not_offered, language, any_day=no_day_given(intent, today)
        ),
        "confidence": intent.confidence,
    }


@router.post("/appointments-parse-intent", response_model=IntentResult)
def parse_booking_request(request: IntentRequest):
    return intent_result(request.text, request.today, request.language, bookable_doctors())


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
WORDS = {
    "en": {
        "to": "to", "comma": ",", "around": "around", "with": "with", "specialty": "",
        "asap": "As soon as possible:", "any_day": "Any day:",
    },
    "ar": {
        "to": "إلى", "comma": "،", "around": "حوالي الساعة", "with": "مع", "specialty": "تخصص ",
        "asap": "في أقرب وقت:", "any_day": "أي يوم:",
    },
}
NOTES = {
    "doctor_not_found": {
        "en": "We couldn't find the doctor you named, so all doctors are shown.",
        "ar": "لم نجد الطبيب الذي ذكرته، لذلك نعرض كل الأطباء.",
    },
    "doctor_not_found_specialty": {
        "en": "We couldn't find the doctor you named, so {specialty} doctors are shown.",
        "ar": "لم نجد الطبيب الذي ذكرته، لذلك نعرض أطباء {specialty}.",
    },
    "specialty_not_offered": {
        "en": "We don't have a doctor for the specialty you asked for, so all doctors are shown.",
        "ar": "لا يوجد لدينا طبيب في التخصص الذي طلبته، لذلك نعرض كل الأطباء.",
    },
}


def describe_dates(date_from: date, date_to: date, time_of_day: str, language: str) -> str:
    """'Mon 9 Nov to Sun 15 Nov, morning' or 'الاثنين 9 نوفمبر إلى الأحد 15 نوفمبر، صباحًا'."""

    def one_day(day: date) -> str:
        return f"{WEEKDAYS[language][day.weekday()]} {day.day} {MONTHS[language][day.month - 1]}"

    dates = one_day(date_from)
    if date_to != date_from:
        dates += f" {WORDS[language]['to']} {one_day(date_to)}"
    return f"{dates}{WORDS[language]['comma']} {TIMES_OF_DAY[language][time_of_day]}"



def specialty_name(specialty: str, language: str) -> str:
    return SPECIALTIES.get(specialty, specialty) if language == "ar" else specialty


def describe_request(
    intent: AiIntent,
    doctor: dict | None,
    specialty: str | None,
    specialty_not_offered: bool,
    language: str,
    any_day: bool = False,
) -> str:
    """'Tue 1 Dec, afternoon, around 16:00, with Dr. Sarah El-Masry', and a note if a doctor wasn't found.

    Only our own wording and names from our lists, never the AI's text.
    ⚠ The booking page reads three things back, because the contract has no fields for them. Keep them if this
    wording changes:
    - the HH:MM, to put the slots nearest that time first;
    - the start "Any day:" / "أي يوم:" (the text named no day), to ask the patient which day;
    - the start "As soon as possible:" / "في أقرب وقت:", to tell the patient "the earliest free times" in the chat.
    """
    words = WORDS[language]
    doctor_not_found = intent.doctor_named and doctor is None
    text = describe_dates(intent.date_from, intent.date_to, intent.time_of_day, language)
    if intent.clock_time:
        text += f"{words['comma']} {words['around']} {intent.clock_time}"
    if doctor:
        name = doctor.get("doctor_name_ar") if language == "ar" else None
        text += f"{words['comma']} {words['with']} {name or doctor['doctor_name']}"
    elif specialty and not doctor_not_found:  # otherwise the note names the specialty
        text += f"{words['comma']} {words['specialty']}{specialty_name(specialty, language)}"
    if intent.as_soon_as_possible:
        text = f"{words['asap']} {text}"
    elif any_day:
        text = f"{words['any_day']} {text}"

    note = None
    if doctor_not_found:
        if specialty:
            note = NOTES["doctor_not_found_specialty"][language].format(specialty=specialty_name(specialty, language))
        else:
            note = NOTES["doctor_not_found"][language]
    elif specialty_not_offered:
        note = NOTES["specialty_not_offered"][language]
    return f"{text}. {note}" if note else text
