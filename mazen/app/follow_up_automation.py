"""follow-up-automation: check in with the patient after a visit, and alert the doctor if they are not better.

    M11  POST /followups-get           the check-in questions
    M12  POST /followups-reply         the patient's answers: fixed safety rule first, then the AI summary
    M13  POST /followups-doctor-list   the doctor's list, flagged first

    create_followups()             job: when a visit has ended, send the patient a check-in
    remind_unanswered_checkins()   job: a check-in still unanswered after 3 days gets one more reminder
    retry_missing_summaries()      job: answers saved while the AI was down get their summary later
"""

import logging
import re
from datetime import datetime, time, timedelta
from typing import Literal

from fastapi import APIRouter
import psycopg
from psycopg import Connection, sql
from pydantic import BaseModel, Field, ValidationError, field_validator

from app import db, gateway
from app.config import settings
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
from app.timeutil import EGYPT, day_text, now, to_text

log = logging.getLogger(__name__)
router = APIRouter()

CHECKIN_OPEN_DAYS = 7
SECOND_REMINDER_AFTER = timedelta(days=3)  # after the first reminder, if the check-in is still unanswered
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


def alert_doctor(followup_id: str, doctor_id: str, patient_id: str = "", flag_reason: str | None = None) -> None:
    """Create a real doctor alert via gateway /internal-svc/alerts in addition to logging."""
    log.warning("Doctor alert: follow-up %s for doctor %s is flagged", followup_id, doctor_id)
    if patient_id and settings.gateway_url:
        gateway.alert_doctor(
            patient_id=patient_id,
            doctor_id=doctor_id,
            followup_id=followup_id,
            flag_reason=flag_reason,
        )


# ---------- The fixed safety rule ----------

# The patient's tap on q1: (trend, flag reason or None).
# ⚠ "same" is flagged because the contract says "symptoms that persist or get worse". Confirm with Karim.
CHOICE_RULE = {
    "worse": ("worsening", "Patient reports symptoms are worse"),
    "same": ("same", "Patient reports symptoms have not improved"),
    "better": ("improving", None),
}

WarningSign = Literal[
    "chest_pain", "breathing", "bleeding", "fainting", "seizure", "self_harm", "allergic_reaction", "stroke"
]

# How each warning sign is named in the doctor's list (flag_reason).
WARNING_SIGN_NAMES: dict[str, str] = {
    "chest_pain": "chest pain",
    "breathing": "trouble breathing",
    "bleeding": "bleeding",
    "fainting": "fainting",
    "seizure": "seizure",
    "self_harm": "thoughts of self-harm",
    "allergic_reaction": "swelling of the face or throat",
    "stroke": "stroke signs",
}

# ⚠ Words in the patient's free text that always flag, in English and Arabic (formal and Egyptian).
# Karim must approve this list. Like the "worse" rule it runs before the AI, so it works when the AI is down.
# It only ever adds a flag: a false alarm ("no chest pain") costs the doctor one look, a miss could cost more.
# Written naturally here; normalise() makes the Arabic spelling variants match.
WARNING_WORDS: dict[str, tuple[str, ...]] = {
    "chest_pain": (
        "chest pain", "pain in my chest", "chest hurts", "chest is hurting", "chest tightness", "tight chest",
        "ألم في الصدر", "ألم بالصدر", "ألم في صدري", "وجع في صدري", "وجع في الصدر", "صدري بيوجعني",
        "صدري واجعني", "صدري مقبوض",
    ),
    "breathing": (
        "can't breathe", "cant breathe", "cannot breathe", "can not breathe", "short of breath",
        "shortness of breath", "hard to breathe", "difficulty breathing", "trouble breathing",
        "struggling to breathe",
        "ضيق في التنفس", "ضيق تنفس", "صعوبة في التنفس", "لا أستطيع التنفس", "مش قادر أتنفس",
        "مش قادرة أتنفس", "مش عارف أتنفس", "مش عارفة أتنفس", "نفسي مقطوع",
    ),
    "bleeding": (
        "bleeding", "coughing blood", "coughing up blood", "vomiting blood", "throwing up blood",
        "blood in my urine", "blood in my stool", "blood in urine", "blood in stool", "blood when i cough",
        "نزيف", "بنزف", "بينزف", "ينزف", "بكح دم", "بيطلع دم", "برجع دم", "دم في البول", "دم في البراز",
        "ترجيع دم", "استفراغ دم",
    ),
    "fainting": (
        "faint", "passed out", "blacked out", "lost consciousness", "unconscious",
        "أغمي علي", "أغمى علي", "إغماء", "فقدت الوعي", "وقعت من طولي",
    ),
    "seizure": ("seizure", "convulsion", "تشنج", "نوبة صرع"),
    "self_harm": (
        "kill myself", "suicide", "suicidal", "end my life", "harm myself", "want to die", "don't want to live",
        "انتحر", "انتحار", "أقتل نفسي", "أموت نفسي", "أنهي حياتي", "عايز أموت", "عايزة أموت",
        "مش عايز أعيش", "مش عايزة أعيش",
    ),
    "allergic_reaction": (
        "swollen lips", "swollen tongue", "swollen throat", "swollen face", "face is swelling", "lips swelled",
        "tongue swelled", "throat is closing", "throat closing", "anaphyla",
        "شفايفي ورمت", "شفايفي وارمة", "لساني ورم", "لساني وارم", "وشي ورم", "وشي وارم", "زوري بيتقفل",
        "تورم في الوجه", "تورم الوجه", "تورم الشفاه", "تورم اللسان",
    ),
    "stroke": (
        "stroke", "slurred speech", "face drooping", "face is drooping", "numb on one side", "weak on one side",
        "can't move my arm", "can't move my leg",
        "جلطة في المخ", "كلامي تقيل", "لساني تقيل", "وشي مايل", "بقي مايل", "مش قادر أحرك إيدي",
        "مش قادر أحرك رجلي",
    ),
}

# Letters that Arabic writers often swap, made the same: أ إ آ -> ا, ى -> ي, ة -> ه. Also one kind of apostrophe.
SAME_LETTERS = str.maketrans({"أ": "ا", "إ": "ا", "آ": "ا", "ى": "ي", "ة": "ه", "’": "'"})
ARABIC_MARKS = re.compile("[ً-ْـ]")  # short-vowel marks, shadda and the stretching line


def normalise(text: str) -> str:
    return ARABIC_MARKS.sub("", text.lower()).translate(SAME_LETTERS)


NORMALISED_WARNING_WORDS = {sign: tuple(normalise(word) for word in words) for sign, words in WARNING_WORDS.items()}


def find_warning_signs(texts: list[str]) -> list[str]:
    """The warning signs whose words appear in the patient's free text (typed, or the checked voice transcript)."""
    text = normalise(" ".join(texts))
    return [sign for sign, words in NORMALISED_WARNING_WORDS.items() if any(word in text for word in words)]


def name_signs(signs: list[str]) -> str:
    return ", ".join(WARNING_SIGN_NAMES[sign] for sign in signs)


def rule_based_check(answers: list[Answer]) -> tuple[str, bool, str | None]:
    """Decide trend and flag from the patient's own choice and words. Returns (trend, flagged, flag_reason).

    This rule runs before the AI and the AI can never undo it: it may add a flag, never remove one.
    The trend always comes from the patient's choice; a warning sign only adds a flag and its reason.
    """
    choice = next((answer.choice for answer in answers if answer.choice), None)
    trend, choice_reason = CHOICE_RULE.get(choice, ("unknown", None))
    reasons = []
    signs = find_warning_signs([answer.text for answer in answers if answer.text])
    if signs:
        reasons.append(f"Patient mentions: {name_signs(signs)}")
    if choice_reason:
        reasons.append(choice_reason)
    return trend, bool(reasons), "; ".join(reasons) or None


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

FOLLOWUP_PROMPT_VERSION = "followup_v2"

FOLLOWUP_SYSTEM_PROMPT = """You summarise a patient's answers to a post-visit check-in for their doctor.
The answers may be in English or Arabic, in any dialect.
Rules:
- Only restate what the patient said. Use only the given answers and never invent anything.
- No diagnosis, no prescriptions, no treatment advice, no medication changes.
- trend is improving, same, worsening, or unknown, based only on the answers.
- summary is one to three short sentences in English that start with "Patient says".
- If the patient asks the doctor a question or asks for something (a call, a visit, a change to a medicine),
  include it as a request, for example "Patient asks whether they can go back to the gym."
- Leave out text that says nothing about the patient's health or care, such as a random word, a test or a greeting.
- warning_signs lists the serious signs the patient says they have or had since the visit:
  - chest_pain: chest pain or tightness
  - breathing: trouble breathing
  - bleeding: bleeding, or blood when coughing, vomiting, or in urine or stool
  - fainting: fainting or passing out
  - seizure: a seizure or convulsions
  - self_harm: thoughts of ending their life or harming themselves
  - allergic_reaction: swelling of the face, lips, tongue or throat
  - stroke: face drooping, slurred speech, or sudden weakness or numbness on one side
  Leave out signs the patient says they do not have or no longer have. If there are none, use an empty list."""

FOLLOWUP_SCHEMA = {
    "type": "object",
    "properties": {
        "trend": {"type": "string", "enum": ["improving", "same", "worsening", "unknown"]},
        "summary": {"type": "string"},
        "warning_signs": {"type": "array", "items": {"type": "string", "enum": list(WARNING_SIGN_NAMES)}},
    },
    "required": ["trend", "summary", "warning_signs"],
}


class AiSummary(BaseModel):
    trend: Trend
    summary: str = Field(min_length=1, max_length=600)
    warning_signs: list[WarningSign] = Field(default_factory=list)

    @field_validator("warning_signs", mode="before")
    @classmethod
    def keep_known_signs(cls, value):
        """An unknown sign is dropped instead of failing the whole summary: the fixed word list is the safety net."""
        if not isinstance(value, list):
            return []
        return list(dict.fromkeys(sign for sign in value if sign in WARNING_SIGN_NAMES))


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
    """Summarise saved answers. The AI may raise a flag or add a reason, but never lowers the rule's flag."""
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

    followup = db.query_one(
        "SELECT doctor_id, trend, flagged, flag_reason FROM followups WHERE followup_id = %s", [followup_id]
    )
    trend = followup["trend"] if followup["trend"] != "unknown" else ai.trend  # the patient's own choice wins

    new_reasons = []
    found_by_rule = find_warning_signs([row["text"] for row in rows if row["text"]])
    found_by_ai = [sign for sign in ai.warning_signs if sign not in found_by_rule]
    if found_by_ai:
        label = "AI notes a possible warning sign" if len(found_by_ai) == 1 else "AI notes possible warning signs"
        new_reasons.append(f"{label}: {name_signs(found_by_ai)}")
    if ai.trend == "worsening" and not followup["flagged"]:
        new_reasons.append("Patient's answers suggest symptoms are getting worse")

    db.execute(
        """UPDATE followups
           SET ai_summary = %s, trend = %s, flagged = flagged OR %s, flag_reason = %s
           WHERE followup_id = %s""",
        [
            ai.summary,
            trend,
            bool(new_reasons),
            "; ".join(filter(None, [followup["flag_reason"], *new_reasons])) or None,
            followup_id,
        ],
    )
    if new_reasons and not followup["flagged"]:
        alert_doctor(followup_id, followup["doctor_id"])


# ---------- M11: the check-in ----------


@router.post("/followups-get", response_model=Checkin)
def get_checkin(request: CheckinRequest):
    reconcile_for_patient(request.patient_id)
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
        close_finished_checkin_reminders(conn)  # its reminder no longer waits for an answer

    # 2. Tell the doctor right away when the rule flagged it, before (and without) the AI.
    if flagged:
        alert_doctor(
            request.followup_id,
            followup["doctor_id"],
            patient_id=request.patient_id,
            flag_reason=flag_reason,
        )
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
    reconcile_for_doctor(request.doctor_id)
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
    Only a summary can be reviewed: none before the patient answers, nor while the AI summary is missing (an "edit"
    that writes the summary is the exception). That is 400 INVALID_INPUT, one of S4's errors.
    """
    followup = db.query_one(
        "SELECT status, ai_summary, approval_status FROM followups WHERE followup_id = %s", [request.followup_id]
    )
    if followup is None:
        raise AppError(404, "FOLLOWUP_NOT_FOUND", "Follow-up not found")
    if followup["approval_status"] == "approved":
        raise AppError(409, "ALREADY_REVIEWED", "Already reviewed")

    edited = request.edited_fields or {}
    new_summary = edited.get("summary") or edited.get("ai_summary")  # "edit" may correct the summary
    if followup["status"] != "answered":
        raise AppError(400, "INVALID_INPUT", "Invalid input", ["entity_id: the patient hasn't answered this check-in"])
    if followup["ai_summary"] is None and not (request.decision == "edit" and new_summary):
        raise AppError(400, "INVALID_INPUT", "Invalid input", ["entity_id: this check-in has no summary to review yet"])

    if request.decision != "reject":
        db.execute(
            "UPDATE followups SET approval_status = 'approved', ai_summary = COALESCE(%s, ai_summary) WHERE followup_id = %s",
            [new_summary, request.followup_id],
        )
    gateway.audit(request.reviewer_id, f"followup_summary_{request.decision}", "followups-approval", "followup", request.followup_id)
    status = "draft" if request.decision == "reject" else "approved"
    return {"followup_id": request.followup_id, "approval_status": status}


# ---------- Jobs ----------


def _resolve_visit_id(conn: Connection, visit: dict) -> str:
    """Resolve real visit_id from TEAM_SCHEMA.visits when available, fallback only if absent."""
    if settings.team_schema:
        try:
            row = conn.execute(
                sql.SQL(
                    """SELECT visit_id FROM {}
                       WHERE appointment_id = %s
                       ORDER BY visited_at DESC LIMIT 1"""
                ).format(sql.SQL("{}.{}").format(sql.Identifier(settings.team_schema), sql.Identifier("visits"))),
                [visit["appointment_id"]],
            ).fetchone()
            if row is not None and row.get("visit_id"):
                return row["visit_id"]
        except psycopg.Error:
            log.debug("Could not query TEAM_SCHEMA.visits; falling back to derived visit_id")
    return visit["appointment_id"].replace("apt_", "visit_")


def create_followups(
    current_time: datetime | None = None,
    only_appointment: str | None = None,
    remind_at: datetime | None = None,
    patient_id: str | None = None,
    doctor_id: str | None = None,
) -> None:
    """Every few minutes (and on read for a patient/doctor): when a booked visit has ended, mark it completed and
    send a check-in.

    ⚠ Not in the contract: nothing else creates follow-ups. Old unanswered check-ins become 'expired'.
    The demo script scripts/end_visit.py runs this at a pretend time just after one visit: only_appointment ends just
    that visit (others keep their real end time), and remind_at sends its check-in reminder now, not at the pretend
    time. Expiry never uses a pretend time later than now.
    """
    current_time = (current_time or now()).astimezone(EGYPT)
    closes_at = datetime.combine(current_time.date() + timedelta(days=CHECKIN_OPEN_DAYS), time(23, 59), EGYPT)

    with db.transaction() as conn:
        finished_visits = conn.execute(
            """UPDATE appointments a SET status = 'completed'
               FROM doctor_slots s JOIN doctors d ON d.doctor_id = s.doctor_id
               WHERE s.slot_id = a.slot_id AND a.status = 'booked' AND s.end_at <= %(time)s
                 AND (%(only)s::text IS NULL OR a.appointment_id = %(only)s)
                 AND (%(patient_id)s::text IS NULL OR a.patient_id = %(patient_id)s)
                 AND (%(doctor_id)s::text IS NULL OR a.doctor_id = %(doctor_id)s)
               RETURNING a.appointment_id, a.patient_id, a.doctor_id, s.start_at, d.doctor_name, d.doctor_name_ar""",
            {"time": current_time, "only": only_appointment, "patient_id": patient_id, "doctor_id": doctor_id},
        ).fetchall()

        for visit in finished_visits:
            visit_id = _resolve_visit_id(conn, visit)
            followup = conn.execute(
                """INSERT INTO followups (patient_id, doctor_id, appointment_id, visit_id, expires_at)
                   VALUES (%s, %s, %s, %s, %s)
                   ON CONFLICT (appointment_id) DO NOTHING
                   RETURNING followup_id""",
                [visit["patient_id"], visit["doctor_id"], visit["appointment_id"], visit_id, closes_at],
            ).fetchone()
            if followup:
                visit_details = {
                    "doctor_name": visit["doctor_name"],
                    "doctor_name_ar": visit["doctor_name_ar"] or visit["doctor_name"],
                    "date": day_text(visit["start_at"]),
                }
                build_reminder(
                    conn, visit["patient_id"], "followup", followup["followup_id"], remind_at or current_time, visit_details
                )
                log.info("Follow-up %s created for visit %s", followup["followup_id"], visit_id)

        conn.execute(
            """UPDATE followups SET status = 'expired'
               WHERE status = 'pending' AND expires_at < %(expiry_time)s
                 AND (%(patient_id)s::text IS NULL OR patient_id = %(patient_id)s)
                 AND (%(doctor_id)s::text IS NULL OR doctor_id = %(doctor_id)s)""",
            {"expiry_time": min(current_time, now()), "patient_id": patient_id, "doctor_id": doctor_id},
        )
        close_finished_checkin_reminders(conn)


def reconcile_for_patient(patient_id: str) -> None:
    """Catch up overdue visit completions and check-in expirations for one patient before reading."""
    create_followups(patient_id=patient_id)


def reconcile_for_doctor(doctor_id: str) -> None:
    """Catch up overdue visit completions and check-in expirations for one doctor before reading."""
    create_followups(doctor_id=doctor_id)


def close_finished_checkin_reminders(conn: Connection) -> None:
    """A check-in's reminders close once it needs no answer, instead of waiting in the patient's list forever:
    answered ones as 'acknowledged' (like answering the reminder itself), expired ones as 'dismissed' (the contract's
    M9 statuses have no 'expired'). It also closes reminders left open before this rule existed.
    """
    conn.execute(
        """UPDATE reminders r
           SET status = CASE f.status WHEN 'answered' THEN 'acknowledged' ELSE 'dismissed' END, snoozed_until = NULL
           FROM followups f
           WHERE r.type = 'followup' AND r.source_id = f.followup_id
             AND f.status IN ('answered', 'expired') AND r.status IN ('pending', 'sent', 'snoozed')"""
    )


def remind_unanswered_checkins(current_time: datetime | None = None) -> None:
    """Every few minutes: a check-in still unanswered 3 days after its reminder gets one more, only once.

    Without it an ignored check-in quietly expires and the doctor never hears how the patient is.
    ⚠ Not in the contract, like create_followups(): an ordinary reminder of type followup with its own wording.
    """
    current_time = (current_time or now()).astimezone(EGYPT)
    with db.transaction() as conn:
        waiting = conn.execute(
            """SELECT f.followup_id, f.patient_id, f.expires_at
               FROM followups f
               JOIN reminders r ON r.type = 'followup' AND r.source_id = f.followup_id
               WHERE f.status = 'pending' AND f.expires_at > %(now)s
               GROUP BY f.followup_id
               HAVING count(*) = 1 AND min(r.scheduled_at) <= %(now)s - %(wait)s""",
            {"now": current_time, "wait": SECOND_REMINDER_AFTER},
        ).fetchall()
        for followup in waiting:
            build_reminder(
                conn,
                followup["patient_id"],
                "followup",
                followup["followup_id"],
                current_time,
                {"date": day_text(followup["expires_at"])},
                template="followup_again",
            )
            log.info("Second reminder for follow-up %s", followup["followup_id"])  # ids only


def retry_missing_summaries() -> None:
    """Every few minutes: answered check-ins without an AI summary (the AI was down) get one."""
    waiting = db.query("SELECT followup_id FROM followups WHERE status = 'answered' AND ai_summary IS NULL")
    for followup in waiting:
        try:
            add_ai_summary(followup["followup_id"])
        except AppError:
            log.warning("AI summary for follow-up %s still not possible", followup["followup_id"])
            return  # the AI is still down; try again next time
