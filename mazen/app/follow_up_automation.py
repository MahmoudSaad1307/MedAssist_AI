"""follow-up-automation: check in with the patient after a visit, and alert the doctor if they are not better.

    M11  POST /followups-get           the check-in questions
    M12  POST /followups-reply         the patient's answers: fixed safety rule first, then the AI summary
    M13  POST /followups-doctor-list   the doctor's list, flagged first

    create_followups()          job: when a visit has ended, send the patient a check-in
    retry_missing_summaries()   job: answers saved while the AI was down get their summary later
"""

import logging
from datetime import datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter
from pydantic import BaseModel, Field, ValidationError

from app import db, gateway
from app.allowed_values import (
    AnswerChoice,
    FollowupStatus,
    Id,
    InputMethod,
    Language,
    Trend,
)
from app.errors import AppError
from app.reminder_format_router import build_reminder, get_preferences
from app.timeutil import EGYPT, now, to_text

log = logging.getLogger(__name__)
router = APIRouter()

CHECKIN_OPEN_DAYS = 7
DEFAULT_LIMIT = 50

# The patient only ever sees this calm message, never whether they were flagged.
CONFIRMATION_MESSAGE = {
    "en": "Thank you. Your doctor will review your answers.",
    "ar": "شكراً لك. سيراجع طبيبك إجاباتك.",
}


# ---------- Shapes ----------


class CheckinRequest(BaseModel):
    followup_id: Id
    patient_id: Id


class Choice(BaseModel):
    value: str
    label: str


class Question(BaseModel):
    question_id: str
    text: str
    type: Literal["choice", "free"]
    choices: list[Choice]


class Checkin(BaseModel):
    followup_id: str
    visit_id: str
    status: FollowupStatus
    questions: list[Question]
    expires_at: str


class Answer(BaseModel):
    question_id: Id
    input_method: InputMethod
    choice: AnswerChoice | None = None
    text: str | None = None  # for voice answers: the transcript the patient already checked
    audio_url: str | None = None


class ReplyRequest(BaseModel):
    followup_id: Id
    patient_id: Id
    language: Language
    answers: list[Answer] = Field(min_length=1)


class ReplyResult(BaseModel):
    followup_id: str
    status: FollowupStatus
    confirmation_message: str


class DoctorListRequest(BaseModel):
    doctor_id: Id
    status: FollowupStatus | None = None
    flagged_only: bool | None = None  # false when missing
    limit: int | None = Field(default=None, ge=1, le=100)  # 50 when missing


class DoctorItem(BaseModel):
    followup_id: str
    patient_id: str
    patient_name: str
    answered_at: str | None
    trend: Trend
    flagged: bool
    flag_reason: str | None
    ai_summary: str | None
    approval_status: Literal["draft", "approved"]


class DoctorList(BaseModel):
    items: list[DoctorItem]
    total: int


class DoctorReview(BaseModel):
    followup_id: Id
    reviewer_id: Id
    decision: Literal["approve", "edit", "reject"]
    edited_fields: dict | None = None


# ---------- Helpers ----------


def find_patient_followup(followup_id: str, patient_id: str) -> dict:
    """Another patient's follow-up counts as not found (contract M11 and M12)."""
    followup = db.query_one(
        "SELECT * FROM followups WHERE followup_id = %s AND patient_id = %s",
        [followup_id, patient_id],
    )
    if followup is None:
        raise AppError(404, "FOLLOWUP_NOT_FOUND", "Follow-up not found")
    return followup


def load_questions(language: str) -> list[dict]:
    """The fixed, doctor-approved questions. The AI never invents questions."""
    return db.query(
        "SELECT question_id, text, type, choices FROM followup_questions WHERE language = %s ORDER BY position",
        [language],
    )


def alert_doctor(followup_id: str, doctor_id: str) -> None:
    """⚠ Karim's alert service has no agreed shape yet. Until it does, the flagged item at the top
    of the doctor's list (M13) is the alert. Ids only in the log."""
    log.warning("Doctor alert: follow-up %s for doctor %s is flagged", followup_id, doctor_id)


# ---------- The fixed safety rule ----------


def rule_based_check(answers: list[Answer]) -> tuple[str, bool, str | None]:
    """Decide trend and flag from the patient's own choice. Returns (trend, flagged, flag_reason).

    This rule runs before the AI and the AI can never undo it: it may add a flag, never remove one.
    ⚠ "same" is flagged because the contract says "symptoms that persist or get worse". Confirm with Karim.
    """
    choice = next((answer.choice for answer in answers if answer.choice), None)
    if choice == "worse":
        return "worsening", True, "Patient reports symptoms are worse"
    if choice == "same":
        return "same", True, "Patient reports symptoms have not improved"
    if choice == "better":
        return "improving", False, None
    return "unknown", False, None


def check_answers(answers: list[Answer], questions: list[dict]) -> None:
    """Every answer must belong to a known question and match its type, or it's 400 INVALID_INPUT."""
    question_types = {question["question_id"]: question["type"] for question in questions}
    problems = []
    seen = set()
    for answer in answers:
        question_type = question_types.get(answer.question_id)
        if question_type is None:
            problems.append(f"{answer.question_id}: unknown question")
        elif answer.question_id in seen:
            problems.append(f"{answer.question_id}: answered twice")
        elif question_type == "choice" and (answer.input_method != "choice" or answer.choice is None):
            problems.append(f"{answer.question_id}: needs a choice (better, same or worse)")
        elif question_type == "free" and (answer.input_method == "choice" or not (answer.text or "").strip()):
            problems.append(f"{answer.question_id}: needs text or a checked voice transcript")
        seen.add(answer.question_id)
    if problems:
        raise AppError(400, "INVALID_INPUT", "Invalid input", problems)


# ---------- The AI summary ----------

FOLLOWUP_PROMPT_VERSION = "followup_v1"

FOLLOWUP_SYSTEM_PROMPT = """You summarise a patient's answers to a post-visit check-in for their doctor.
Rules:
- Only restate what the patient said. Use only the given answers and never invent anything.
- No diagnosis, no prescriptions, no treatment advice, no medication changes.
- trend is improving, same, worsening, or unknown, based only on the answers.
- summary is one or two short sentences in English that start with "Patient says"."""

FOLLOWUP_SCHEMA = {
    "type": "object",
    "properties": {
        "trend": {"type": "string", "enum": ["improving", "same", "worsening", "unknown"]},
        "summary": {"type": "string"},
    },
    "required": ["trend", "summary"],
}


class AiSummary(BaseModel):
    trend: Trend
    summary: str = Field(min_length=1, max_length=600)


def summarise_answers(answer_lines: list[str]) -> AiSummary:
    """Ask the AI to summarise. Only the answers are sent: no names, no ids. Also used by evals/run_evals.py."""
    answer = gateway.llm(
        workflow_id="followups-reply",
        prompt_version=FOLLOWUP_PROMPT_VERSION,
        system_prompt=FOLLOWUP_SYSTEM_PROMPT,
        user_prompt="\n".join(answer_lines),
        response_schema=FOLLOWUP_SCHEMA,
    )
    try:
        return AiSummary.model_validate(answer)
    except ValidationError:
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer was not valid") from None


def add_ai_summary(followup_id: str) -> None:
    """Summarise saved answers. The AI may raise a flag but never lowers the rule's flag."""
    rows = db.query(
        """SELECT q.text AS question, a.choice, a.text
           FROM followup_answers a
           JOIN followup_questions q ON q.question_id = a.question_id AND q.language = 'en'
           WHERE a.followup_id = %s
           ORDER BY q.position""",
        [followup_id],
    )
    lines = [f"Q: {row['question']}\nA: {row['choice'] or row['text']}" for row in rows]
    ai = summarise_answers(lines)

    followup = db.query_one("SELECT doctor_id, trend, flagged FROM followups WHERE followup_id = %s", [followup_id])
    trend = followup["trend"] if followup["trend"] != "unknown" else ai.trend  # the patient's own choice wins
    ai_raises_flag = ai.trend == "worsening" and not followup["flagged"]
    db.execute(
        """UPDATE followups
           SET ai_summary = %s, trend = %s,
               flagged = flagged OR %s,
               flag_reason = COALESCE(flag_reason, %s)
           WHERE followup_id = %s""",
        [
            ai.summary,
            trend,
            ai_raises_flag,
            "Patient's answers suggest symptoms are getting worse" if ai_raises_flag else None,
            followup_id,
        ],
    )
    if ai_raises_flag:
        alert_doctor(followup_id, followup["doctor_id"])


# ---------- M11: the check-in ----------


@router.post("/followups-get", response_model=Checkin)
def get_checkin(request: CheckinRequest):
    followup = find_patient_followup(request.followup_id, request.patient_id)
    # An answered check-in is returned read-only, even later on (contract M11).
    if followup["status"] != "answered" and followup["expires_at"] < now():
        raise AppError(409, "FOLLOWUP_EXPIRED", "Follow-up has expired")

    language = get_preferences(request.patient_id)["language"]
    return {
        "followup_id": followup["followup_id"],
        "visit_id": followup["visit_id"],
        "status": followup["status"],
        "questions": load_questions(language),
        "expires_at": to_text(followup["expires_at"]),
    }


# ---------- M12: the patient's answers ----------


@router.post("/followups-reply", response_model=ReplyResult)
def submit_answers(request: ReplyRequest):
    followup = find_patient_followup(request.followup_id, request.patient_id)
    if followup["status"] == "answered":
        raise AppError(409, "FOLLOWUP_ALREADY_ANSWERED", "Follow-up already answered")
    if followup["expires_at"] < now():
        raise AppError(409, "FOLLOWUP_EXPIRED", "Follow-up has expired")
    check_answers(request.answers, load_questions(request.language))

    # 1. Save the answers and the rule's decision first, so nothing is lost if the AI fails.
    trend, flagged, flag_reason = rule_based_check(request.answers)
    with db.transaction() as conn:
        saved = conn.execute(
            """UPDATE followups
               SET status = 'answered', answered_at = %s, trend = %s, flagged = %s, flag_reason = %s
               WHERE followup_id = %s AND status = 'pending'""",
            [now(), trend, flagged, flag_reason, request.followup_id],
        )
        if saved.rowcount == 0:  # a second submit got here first
            raise AppError(409, "FOLLOWUP_ALREADY_ANSWERED", "Follow-up already answered")
        for answer in request.answers:
            conn.execute(
                """INSERT INTO followup_answers (followup_id, question_id, input_method, choice, text, audio_url)
                   VALUES (%s, %s, %s, %s, %s, %s)""",
                [
                    request.followup_id,
                    answer.question_id,
                    answer.input_method,
                    answer.choice,
                    answer.text,
                    answer.audio_url if answer.input_method == "voice" else None,
                ],
            )

    # 2. Tell the doctor right away when the rule flagged it, before (and without) the AI.
    if flagged:
        alert_doctor(request.followup_id, followup["doctor_id"])
    gateway.audit(request.patient_id, "followup_answered", "followups-reply", "followup", request.followup_id)

    # 3. The AI summary. If the AI is down this raises 503 AI_UNAVAILABLE as the contract says;
    #    the answers are already saved and retry_missing_summaries() adds the summary later.
    add_ai_summary(request.followup_id)

    return {
        "followup_id": request.followup_id,
        "status": "answered",
        "confirmation_message": CONFIRMATION_MESSAGE[request.language],
    }


# ---------- M13: the doctor's list ----------


@router.post("/followups-doctor-list", response_model=DoctorList)
def list_for_doctor(request: DoctorListRequest):
    # The contract lists no "doctor not found" error here, so an unknown doctor simply has an empty list.
    rows = db.query(
        """SELECT f.*, p.patient_name
           FROM followups f JOIN patients p ON p.patient_id = f.patient_id
           WHERE f.doctor_id = %(doctor_id)s
             AND (%(status)s::text IS NULL OR f.status = %(status)s)
             AND (NOT %(flagged_only)s OR f.flagged)
           ORDER BY f.flagged DESC, f.answered_at DESC NULLS LAST, f.created_at DESC
           LIMIT %(limit)s""",
        {
            "doctor_id": request.doctor_id,
            "status": request.status,
            "flagged_only": bool(request.flagged_only),
            "limit": request.limit or DEFAULT_LIMIT,
        },
    )
    items = [
        {
            "followup_id": row["followup_id"],
            "patient_id": row["patient_id"],
            "patient_name": row["patient_name"],
            "answered_at": to_text(row["answered_at"]),
            "trend": row["trend"] or "unknown",
            "flagged": row["flagged"],
            "flag_reason": row["flag_reason"],
            "ai_summary": row["ai_summary"],
            "approval_status": row["approval_status"],
        }
        for row in rows
    ]
    return {"items": items, "total": len(items)}


# ---------- Doctor approval (⚠ not in the contract) ----------


@router.post("/followups-approval")
def record_doctor_review(request: DoctorReview):
    """⚠ Not in the contract: how a doctor's decision on /api/approvals (5.4) reaches M13's approval_status.
    The local gateway calls this for entity_type "followup_summary". Agree the real way with Mahmoud and Karim.

    M13 only knows "draft" and "approved", so a rejected summary stays "draft".
    """
    followup = db.query_one("SELECT approval_status FROM followups WHERE followup_id = %s", [request.followup_id])
    if followup is None:
        raise AppError(404, "FOLLOWUP_NOT_FOUND", "Follow-up not found")
    if followup["approval_status"] == "approved":
        raise AppError(409, "ALREADY_REVIEWED", "Already reviewed")

    if request.decision != "reject":
        edited = request.edited_fields or {}
        new_summary = edited.get("summary") or edited.get("ai_summary")  # "edit" may correct the summary
        db.execute(
            "UPDATE followups SET approval_status = 'approved', ai_summary = COALESCE(%s, ai_summary) WHERE followup_id = %s",
            [new_summary, request.followup_id],
        )
    gateway.audit(request.reviewer_id, f"followup_summary_{request.decision}", "followups-approval", "followup", request.followup_id)
    status = "draft" if request.decision == "reject" else "approved"
    return {"followup_id": request.followup_id, "approval_status": status}


# ---------- Jobs ----------


def create_followups(current_time: datetime | None = None) -> None:
    """Every few minutes: when a booked visit has ended, mark it completed and send a check-in.

    ⚠ Not in the contract: nothing else creates follow-ups. Old unanswered check-ins become 'expired'.
    """
    current_time = (current_time or now()).astimezone(EGYPT)
    closes_at = datetime.combine(current_time.date() + timedelta(days=CHECKIN_OPEN_DAYS), time(23, 59), EGYPT)

    with db.transaction() as conn:
        finished_visits = conn.execute(
            """UPDATE appointments a SET status = 'completed'
               FROM doctor_slots s
               WHERE s.slot_id = a.slot_id AND a.status = 'booked' AND s.end_at <= %s
               RETURNING a.appointment_id, a.patient_id, a.doctor_id""",
            [current_time],
        ).fetchall()

        for visit in finished_visits:
            # ⚠ Stand-in visit id until Mahmoud's visits table exists: apt_0001 -> visit_0001
            visit_id = visit["appointment_id"].replace("apt_", "visit_")
            followup = conn.execute(
                """INSERT INTO followups (patient_id, doctor_id, appointment_id, visit_id, expires_at)
                   VALUES (%s, %s, %s, %s, %s)
                   ON CONFLICT (appointment_id) DO NOTHING
                   RETURNING followup_id""",
                [visit["patient_id"], visit["doctor_id"], visit["appointment_id"], visit_id, closes_at],
            ).fetchone()
            if followup:
                build_reminder(conn, visit["patient_id"], "followup", followup["followup_id"], current_time, {})
                log.info("Follow-up %s created for visit %s", followup["followup_id"], visit_id)

        conn.execute(
            "UPDATE followups SET status = 'expired' WHERE status = 'pending' AND expires_at < %s",
            [current_time],
        )


def retry_missing_summaries() -> None:
    """Every few minutes: answered check-ins without an AI summary (the AI was down) get one."""
    waiting = db.query("SELECT followup_id FROM followups WHERE status = 'answered' AND ai_summary IS NULL")
    for followup in waiting:
        try:
            add_ai_summary(followup["followup_id"])
        except AppError:
            log.warning("AI summary for follow-up %s still not possible", followup["followup_id"])
            return  # the AI is still down; try again next time
