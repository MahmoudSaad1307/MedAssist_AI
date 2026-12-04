"""medication-reminders: the patient's reminder list, their answers, and the scheduled reminder jobs.

    M9   POST /reminders-list   a patient's reminders (appointment, medication and follow-up)
    M10  POST /reminders-ack    the patient answers: taken, snooze, dismiss or confirm

    reminders_due_now()              job, every minute on the minute: the two below, in this order
    generate_medication_reminders()  a reminder per medication at each of the patient's chosen times
    send_due_reminders()             due reminders become 'sent', so they show up for the patient
"""

import logging
from datetime import datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, model_validator

from app import db
from app.allowed_values import (
    Id,
    ReminderAction,
    ReminderFormat,
    ReminderIcon,
    ReminderStatus,
    ReminderType,
)
from app.config import settings
from app.errors import AppError
from app.follow_up_automation import reconcile_for_patient
from app.patients import require_patient
from app.reminder_format_router import (
    build_reminder,
    get_preferences,
    reminder_response,
)
from app.timeutil import EGYPT, now, to_text

log = logging.getLogger(__name__)
router = APIRouter()

DEFAULT_LIMIT = 20

# What each answer does to the reminder (contract M10).
NEW_STATUS = {"taken": "acknowledged", "confirm": "acknowledged", "snooze": "snoozed", "dismiss": "dismissed"}

# A dose time from the last few minutes still counts, so a short restart of the service doesn't skip it.
CATCH_UP_WINDOW = timedelta(minutes=5)


# ---------- Shapes ----------


class ListRemindersRequest(BaseModel):
    patient_id: Id
    status: ReminderStatus | None = None
    limit: int | None = Field(default=None, ge=1, le=50)  # 20 when missing


class Audio(BaseModel):
    url: str | None
    transcript: str | None


class Reminder(BaseModel):
    reminder_id: str
    type: ReminderType
    source_id: str | None  # contract 0.3: the check-in or appointment it is about, None for medication
    format: ReminderFormat
    scheduled_at: str
    status: ReminderStatus
    lock_screen_text: str
    title: str
    body_text: str
    icon: ReminderIcon
    audio: Audio
    actions: list[ReminderAction]


class ReminderList(BaseModel):
    items: list[Reminder]
    total: int


class AnswerReminderRequest(BaseModel):
    reminder_id: Id
    patient_id: Id
    action: ReminderAction
    snooze_minutes: Literal[5, 10, 15, 30, 60] | None = None

    @model_validator(mode="after")
    def snooze_needs_minutes(self):
        if self.action == "snooze" and self.snooze_minutes is None:
            raise ValueError("snooze_minutes is required when action is snooze")
        return self


class AnswerResult(BaseModel):
    reminder_id: str
    status: ReminderStatus
    next_scheduled_at: str | None


# ---------- M9: list ----------


@router.post("/reminders-list", response_model=ReminderList)
def list_reminders(request: ListRemindersRequest):
    require_patient(request.patient_id)
    reconcile_for_patient(request.patient_id)
    if settings.run_jobs:
        send_due_reminders(patient_id=request.patient_id)
    rows = db.query(
        """SELECT * FROM reminders
           WHERE patient_id = %(patient_id)s AND (%(status)s::text IS NULL OR status = %(status)s)
           ORDER BY scheduled_at DESC
           LIMIT %(limit)s""",
        {"patient_id": request.patient_id, "status": request.status, "limit": request.limit or DEFAULT_LIMIT},
    )
    items = [reminder_response(row) for row in rows]
    return {"items": items, "total": len(items)}


# ---------- M10: the patient answers ----------


@router.post("/reminders-ack", response_model=AnswerResult)
def answer_reminder(request: AnswerReminderRequest):
    reminder = db.query_one(
        "SELECT status FROM reminders WHERE reminder_id = %s AND patient_id = %s",
        [request.reminder_id, request.patient_id],
    )
    if reminder is None:  # another patient's reminder counts as not found
        raise AppError(404, "REMINDER_NOT_FOUND", "Reminder not found")
    if reminder["status"] in ("acknowledged", "dismissed"):
        raise AppError(409, "REMINDER_ALREADY_HANDLED", "Reminder already handled")

    new_status = NEW_STATUS[request.action]
    snoozed_until = now() + timedelta(minutes=request.snooze_minutes) if request.action == "snooze" else None
    db.execute(
        "UPDATE reminders SET status = %s, snoozed_until = %s WHERE reminder_id = %s",
        [new_status, snoozed_until, request.reminder_id],
    )
    return {"reminder_id": request.reminder_id, "status": new_status, "next_scheduled_at": to_text(snoozed_until)}


# ---------- Jobs ----------


def generate_medication_reminders(current_time: datetime | None = None) -> None:
    """Every minute: for each active medication, create a reminder at each of the patient's chosen times.

    ⚠ Not in the contract: where medications come from. We use our local `medications` table
    until Mahmoud's exists. The unique index on reminders stops a dose being reminded twice.
    """
    current_time = (current_time or now()).astimezone(EGYPT)
    medications = db.query("SELECT medication_id, patient_id, name, dose FROM medications WHERE active")

    with db.transaction() as conn:
        for medication in medications:
            for clock in get_preferences(medication["patient_id"])["times"]:
                dose_time = datetime.combine(current_time.date(), time.fromisoformat(clock), EGYPT)
                if current_time - CATCH_UP_WINDOW < dose_time <= current_time:
                    build_reminder(
                        conn,
                        medication["patient_id"],
                        "medication",
                        medication["medication_id"],
                        dose_time,
                        {"medication_name": medication["name"], "dose": medication["dose"]},
                    )


def send_due_reminders(current_time: datetime | None = None, patient_id: str | None = None) -> None:
    """Every minute (and on read when jobs are active): reminders that are due (or whose snooze is over) become 'sent'.

    The contract has no push or email channel: 'sent' reminders appear in the patient's list (M9),
    and the page shows lock_screen_text on its simulated lock screen.
    """
    current_time = current_time or now()
    sent = db.query(
        """UPDATE reminders SET status = 'sent', sent_at = %(now)s, snoozed_until = NULL
           WHERE (%(patient_id)s::text IS NULL OR patient_id = %(patient_id)s)
             AND (
               (status = 'pending' AND scheduled_at <= %(now)s)
               OR (status = 'snoozed' AND snoozed_until <= %(now)s)
             )
           RETURNING reminder_id""",
        {"now": current_time, "patient_id": patient_id},
    )
    for reminder in sent:
        log.info("Reminder %s sent", reminder["reminder_id"])  # ids only, never the reminder text


def reminders_due_now(current_time: datetime | None = None) -> None:
    """Every minute on the minute: create the medication reminders whose time has come, then send all that are due.

    One job, in this order, so a dose at 04:01 is created and sent at 04:01. As two separate jobs, a reminder was
    created at the first run after its time and only sent at the next one: up to 2 minutes late.
    """
    current_time = current_time or now()
    generate_medication_reminders(current_time)
    send_due_reminders(current_time)
