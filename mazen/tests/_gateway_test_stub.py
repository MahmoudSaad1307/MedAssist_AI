"""A local stand-in for Mahmoud's gateway, for development and demos only. Retire it once the real gateway runs.

It does the gateway's two jobs:

1. The services Mazen's service calls (api-contract.md Part 5), with exactly the contract's shapes:
     POST /api/llm     a simple fake AI, or a real model when LLM_API_KEY, LLM_BASE_URL and MODEL_NAME are set
                       (any OpenAI-compatible provider, e.g. Groq)
     POST /api/tts     answers with a made-up audio URL (no real audio is produced)
     POST /api/audit   keeps records in memory; GET /stub/audit-log shows them

2. The page's side. The web page sends GET/PUT/DELETE to /api/... paths; the gateway turns each one into
   the contract's POST (rule 2) and passes the answer back unchanged. Point the page's VITE_API_BASE_URL here.

Start it with:  uv run uvicorn gateway_stub.main:app --port 8200
"""

import hashlib
import json
import logging
import re
import time
from datetime import date, timedelta
from typing import Literal

import httpx
from fastapi import Body, FastAPI, Request, Response
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from app.errors import AppError, add_error_handlers
from app.timeutil import now, to_text

log = logging.getLogger(__name__)


class StubSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    mazen_service_url: str
    medassist_key: str  # the key Mazen's service expects
    public_url: str  # used to build the fake audio URLs
    allowed_origin: str  # the web page's address, for CORS
    # A real model, from any OpenAI-compatible provider. Leave LLM_API_KEY empty to use the fake AI.
    llm_api_key: str = ""
    llm_base_url: str = ""  # e.g. https://api.groq.com/openai/v1
    model_name: str = ""  # e.g. openai/gpt-oss-120b


settings = StubSettings()
service = httpx.Client(
    base_url=settings.mazen_service_url,
    headers={"X-MedAssist-Key": settings.medassist_key},
    timeout=60,
)

app = FastAPI(title="Gateway stub (local only)")
add_error_handlers(app)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.allowed_origin],
    allow_methods=["*"],
    allow_headers=["*"],
)

AUDIT_LOG: list[dict] = []
PATIENTS: dict[str, dict] = {}
ai_switch = {"down": False}  # POST /stub/ai-down {"down": true} to test what happens when the AI is down


@app.get("/health")
def health():
    return {"status": "ok"}


# =====================================================================
# 1. Services for Mazen's service (api-contract.md Part 5)
# =====================================================================


class LlmRequest(BaseModel):
    workflow_id: str = Field(min_length=1)
    prompt_version: str = Field(min_length=1)
    system_prompt: str = Field(min_length=1)
    user_prompt: str = Field(min_length=1)
    response_schema: dict | None = None
    temperature: float = Field(default=0.2, ge=0, le=1)


@app.post("/api/llm")
@app.post("/internal-svc/llm")
def llm(request: LlmRequest):
    if ai_switch["down"]:
        raise AppError(503, "AI_UNAVAILABLE", "AI service is unavailable")

    started = time.monotonic()
    if settings.llm_api_key:
        model, output = settings.model_name, ask_real_model(request)
    else:
        model, output = "fake-stub-ai", ask_fake_ai(request)

    # Like the real gateway, every AI call is audited automatically.
    write_audit(
        {
            "actor": "system",
            "action": "ai_call",
            "workflow_id": request.workflow_id,
            "entity_type": "ai_call",
            "entity_id": request.workflow_id,
            "model": model,
            "prompt_version": request.prompt_version,
        }
    )
    latency_ms = int((time.monotonic() - started) * 1000)
    return {"output": output, "model": model, "prompt_version": request.prompt_version, "latency_ms": latency_ms}


@app.post("/stub/ai-down")
def switch_ai(down: bool = Body(embed=True)):
    ai_switch["down"] = down
    return ai_switch


def ask_real_model(request: LlmRequest):
    """Ask a real model through the OpenAI-compatible chat API (Groq, OpenAI, ...).

    Only the prompts are sent: Mazen's service never puts patient ids or names in them.
    """
    if not (settings.llm_base_url and settings.model_name):
        raise AppError(500, "INTERNAL_ERROR", "LLM_BASE_URL and MODEL_NAME must be set with LLM_API_KEY")
    body = {
        "model": settings.model_name,
        "messages": [
            {"role": "system", "content": request.system_prompt},
            {"role": "user", "content": request.user_prompt},
        ],
        "temperature": request.temperature,
    }
    if request.response_schema:
        body["response_format"] = {"type": "json_schema", "json_schema": {"name": "answer", "schema": request.response_schema}}

    for _ in (1, 2):  # contract 5.2: one automatic retry when the answer doesn't fit the schema
        response = post_to_model(body)
        if response.status_code == 400 and provider_error_code(response) == "json_validate_failed":
            continue  # Groq refused an answer that broke the schema: try once more
        if response.status_code != 200:
            # Only the status and error code are logged: the provider's message can quote the prompt.
            log.error("AI provider answered %s (%s)", response.status_code, provider_error_code(response))
            raise AppError(503, "AI_UNAVAILABLE", "AI service is unavailable")

        content = response.json()["choices"][0]["message"]["content"]
        if not request.response_schema:
            return content
        try:
            output = json.loads(content)
        except json.JSONDecodeError:
            continue
        required = request.response_schema.get("required", [])
        if isinstance(output, dict) and all(key in output for key in required):
            return output
    raise AppError(502, "AI_INVALID_OUTPUT", "AI answer did not match the schema")


# The page gives up after 15 seconds, so wait at most this long in total for a provider's rate limit.
MAX_RATE_LIMIT_WAIT_SECONDS = 10.0


def post_to_model(body: dict) -> httpx.Response:
    """Send one request to the provider. Free plans (like Groq's) allow only so many tokens a minute: when the
    provider answers 429, wait as long as it asks (retry-after) and send again, up to the limit above."""
    waited = 0.0
    while True:
        try:
            response = httpx.post(
                f"{settings.llm_base_url.rstrip('/')}/chat/completions",
                headers={"Authorization": f"Bearer {settings.llm_api_key}"},
                json=body,
                timeout=60,
            )
        except httpx.TransportError:
            raise AppError(503, "AI_UNAVAILABLE", "AI service is unavailable") from None

        pause = retry_after_seconds(response)
        if response.status_code != 429 or waited + pause > MAX_RATE_LIMIT_WAIT_SECONDS:
            return response
        log.warning("AI provider rate limit: waiting %.1f seconds", pause)
        time.sleep(pause)
        waited += pause


def retry_after_seconds(response: httpx.Response) -> float:
    try:
        return float(response.headers.get("retry-after", 2))
    except ValueError:
        return 2.0


def provider_error_code(response: httpx.Response) -> str:
    try:
        return str(response.json()["error"].get("code") or response.json()["error"].get("type"))
    except (ValueError, KeyError, TypeError, AttributeError):
        return "unknown"


# --- The fake AI: keyword rules, good enough for demos and tests. It is not a real model. ---

TOMORROW = ("tomorrow", "بكرة", "بكره", "بكرا", "غدا", "غدًا", "غداً")
NEXT_WEEK = ("next week", "الأسبوع الجاي", "الاسبوع الجاي", "الأسبوع القادم", "الاسبوع القادم", "الأسبوع اللي جاي")
TODAY = ("today", "النهارده", "النهاردة", "اليوم")
MORNING = ("morning", "الصبح", "صباح")
AFTERNOON = ("afternoon", "بعد الظهر", "العصر")
EVENING = ("evening", "night", "بالليل", "مساء", "المسا")
WORSE = ("worse", "أسوأ", "اسوأ", "still", "لسه", "مازال", "pain", "ألم", "وجع")
BETTER = ("better", "أفضل", "أحسن", "احسن", "improv")
SAME = ("same", "كما هو", "زي ما")
ASAP = ("as soon as possible", "asap", "earliest", "first available", "أقرب موعد", "أقرب ميعاد", "في أسرع وقت",
        "بأسرع وقت", "أول ميعاد")
# A kind of doctor the patient asks for, never a symptom. Dermatology isn't offered: it tests that path.
SPECIALTY_WORDS = {
    "Cardiology": ("cardiologist", "heart doctor", "دكتور قلب", "دكتورة قلب"),
    "Pediatrics": ("pediatrician", "children's doctor", "kids doctor", "دكتور أطفال", "دكتورة أطفال"),
    "Endocrinology & Diabetes": ("endocrinologist", "diabetes doctor", "دكتور سكر", "دكتور غدد"),
    "Pulmonology": ("pulmonologist", "chest doctor", "lung doctor", "دكتور صدر", "دكتور صدرية"),
    "Internal Medicine": ("internist", "دكتور باطنة", "دكتور باطنه"),
    "Dermatology": ("dermatologist", "skin doctor", "دكتور جلدية"),
}
ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")
CLOCK_WITH_AM_PM = re.compile(r"\b(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b")
CLOCK_AFTER_AT = re.compile(r"(?:\bat|الساعة|الساعه)\s*(\d{1,2})(?::(\d{2}))?")
NAMED_DOCTOR = re.compile(r"\bdr\.?\s+[a-z]|(?:^|\s)د\.\s*\S")


def ask_fake_ai(request: LlmRequest) -> dict:
    if request.workflow_id == "appointments-parse-intent":
        return fake_intent(request.user_prompt)
    if request.workflow_id == "followups-reply":
        return fake_summary(request.user_prompt)
    raise AppError(400, "INVALID_INPUT", "The fake AI only knows Mazen's workflows")


def contains_any(text: str, words: tuple[str, ...]) -> bool:
    return any(word in text for word in words)


def fake_clock_time(text: str) -> str | None:
    """"at 4pm", "4 pm", "at 16:00", "الساعة 10": HH:MM, or None. Without am or pm, clinic hours: "at 4" is 16:00."""
    text = text.translate(ARABIC_DIGITS)
    match = CLOCK_WITH_AM_PM.search(text)
    if match:
        hour = int(match[1]) % 12 + (12 if match[3] == "pm" else 0)
        return f"{hour:02d}:{match[2] or '00'}" if hour < 24 else None
    match = CLOCK_AFTER_AT.search(text)
    if match:
        hour = int(match[1])
        hour = hour + 12 if 1 <= hour <= 8 else hour
        return f"{hour:02d}:{match[2] or '00'}" if hour < 24 else None
    return None


def fake_doctor(user_prompt: str, text: str) -> str | None:
    """A doctor from the prompt's list whose first name is in the text, in English or Arabic."""
    doctors = re.search(r"Doctors: (.*)", user_prompt)
    for entry in (doctors[1].split("; ") if doctors else []):
        match = re.match(r"(\S+) = Dr\. (\S+).* / د\. (\S+)", entry)
        if match and (match[2].lower() in text or match[3] in text):
            return match[1]
    return None


def fake_intent(user_prompt: str) -> dict:
    today = date.fromisoformat(re.search(r"Today is (\d{4}-\d{2}-\d{2})", user_prompt).group(1))
    text = user_prompt.split("Text:", 1)[1].lower()

    date_from = date_to = None
    if contains_any(text, TOMORROW):
        date_from = date_to = today + timedelta(days=1)
    elif contains_any(text, NEXT_WEEK):
        date_from = today + timedelta(days=(5 - today.weekday()) % 7 or 7)  # next Saturday: the week starts on Saturday
        date_to = date_from + timedelta(days=6)  # to Friday
    elif contains_any(text, TODAY):
        date_from = date_to = today

    if contains_any(text, MORNING):
        time_of_day = "morning"
    elif contains_any(text, AFTERNOON):
        time_of_day = "afternoon"
    elif contains_any(text, EVENING):
        time_of_day = "evening"
    else:
        time_of_day = "any"

    clock_time = fake_clock_time(text)
    as_soon_as_possible = contains_any(text, ASAP)
    has_time = time_of_day != "any" or clock_time is not None
    if date_from is None and has_time and not as_soon_as_possible:  # a time but no date: the next 7 days
        date_from, date_to = today + timedelta(days=1), today + timedelta(days=7)

    doctor_id = fake_doctor(user_prompt, text)
    doctor_named = doctor_id is not None or NAMED_DOCTOR.search(text) is not None
    specialty = next((name for name, words in SPECIALTY_WORDS.items() if contains_any(text, words)), None)

    found = date_from is not None or as_soon_as_possible
    return {
        "found": found,
        "date_from": date_from.isoformat() if date_from else None,
        "date_to": date_to.isoformat() if date_to else None,
        "time_of_day": time_of_day,
        "clock_time": clock_time,
        "as_soon_as_possible": as_soon_as_possible,
        "whole_next_week": contains_any(text, NEXT_WEEK),
        "doctor_named": doctor_named,
        "doctor_id": doctor_id,
        "specialty": specialty,
        "confidence": 0.9 if found else 0.0,
    }


def fake_summary(user_prompt: str) -> dict:
    answers = [line[3:] for line in user_prompt.splitlines() if line.startswith("A: ")]
    text = " ".join(answers).lower()
    if contains_any(text, WORSE):
        trend = "worsening"
    elif contains_any(text, BETTER):
        trend = "improving"
    elif contains_any(text, SAME):
        trend = "same"
    else:
        trend = "unknown"
    # No warning signs here: the service's own fixed word list finds those, with or without a real AI.
    return {"trend": trend, "summary": ("Patient says: " + "; ".join(answers))[:300], "warning_signs": []}


class TtsRequest(BaseModel):
    text: str = Field(min_length=1)
    language: Literal["ar", "en"]
    voice: str | None = None
    speed: float | None = Field(default=1.0, ge=0.75, le=2.0)


@app.post("/api/tts")
@app.post("/internal-svc/tts")
def tts(request: TtsRequest):
    if len(request.text) > 5000:
        raise AppError(400, "TEXT_TOO_LONG", "Text is longer than 5000 characters")
    name = hashlib.sha1(f"{request.language}:{request.text}".encode()).hexdigest()[:12]
    return {
        "audio_url": f"{settings.public_url}/audio/{name}.mp3",  # made up: no real audio file exists
        "duration_seconds": round(len(request.text) / 15, 1),
        "characters": len(request.text),
    }


class AuditRecord(BaseModel):
    actor: str = Field(min_length=1)
    action: str = Field(min_length=1)
    workflow_id: str = Field(min_length=1)
    entity_type: str = Field(min_length=1)
    entity_id: str = Field(min_length=1)
    model: str | None = None
    prompt_version: str | None = None


@app.post("/api/audit")
@app.post("/internal-svc/audit")
def audit(record: AuditRecord):
    return write_audit(record.model_dump())


def write_audit(record: dict) -> dict:
    audit_id = f"aud_{len(AUDIT_LOG) + 1:06d}"
    AUDIT_LOG.append({"audit_id": audit_id, "at": to_text(now()), **record})
    return {"audit_id": audit_id}


@app.get("/stub/audit-log")
def show_audit_log():
    return AUDIT_LOG


# =====================================================================
# 2. The page's side: turn the page's calls into the contract's POSTs
# =====================================================================


def forward(contract_path: str, body: dict) -> Response:
    """Send the request on to Mazen's service and pass its answer back exactly as it came."""
    try:
        answer = service.post(f"/{contract_path}", json=body)
    except httpx.TransportError:
        raise AppError(500, "INTERNAL_ERROR", "Mazen's service is not reachable") from None
    return Response(content=answer.content, status_code=answer.status_code, media_type="application/json")


def query_of(request: Request) -> dict:
    return dict(request.query_params)


@app.post("/api/appointments/parse-intent")  # M1
def page_parse_intent(body: dict | None = Body(default=None)):
    return forward("appointments-parse-intent", body or {})


@app.get("/api/appointments/slots")  # M2
def page_free_slots(request: Request):
    return forward("appointments-slots", query_of(request))


@app.post("/api/appointments")  # M3
def page_book(body: dict | None = Body(default=None)):
    return forward("appointments-create", body or {})


@app.get("/api/appointments")  # M4
def page_list_appointments(request: Request):
    return forward("appointments-list", query_of(request))


@app.delete("/api/appointments/{appointment_id}")  # M5
def page_cancel(appointment_id: str, body: dict | None = Body(default=None)):
    return forward("appointments-cancel", {**(body or {}), "appointment_id": appointment_id})


@app.put("/api/appointments/{appointment_id}")  # M6
def page_reschedule(appointment_id: str, body: dict | None = Body(default=None)):
    return forward("appointments-reschedule", {**(body or {}), "appointment_id": appointment_id})


# M7–M13 use the contract's addresses (api-contract.md, gateway table), like Mahmoud's gateway: an id in the address is
# added to what the service receives.


@app.get("/api/patients/{patient_id}")
def get_patient(patient_id: str):
    patient = PATIENTS.get(patient_id)
    if patient is None:
        raise AppError(404, "PATIENT_NOT_FOUND", "Patient not found")
    return patient


@app.get("/api/patients/{patient_id}/preferences")  # M7
def page_get_preferences(patient_id: str):
    return forward("preferences-get", {"patient_id": patient_id})


@app.put("/api/patients/{patient_id}/preferences")  # M8
def page_save_preferences(patient_id: str, body: dict | None = Body(default=None)):
    return forward("preferences-update", {**(body or {}), "patient_id": patient_id})


@app.get("/api/reminders")  # M9
def page_list_reminders(request: Request):
    return forward("reminders-list", query_of(request))


@app.post("/api/reminders/{reminder_id}/ack")  # M10
def page_answer_reminder(reminder_id: str, body: dict | None = Body(default=None)):
    return forward("reminders-ack", {**(body or {}), "reminder_id": reminder_id})


@app.get("/api/followups/{followup_id}")  # M11
def page_get_checkin(followup_id: str, request: Request):
    return forward("followups-get", {**query_of(request), "followup_id": followup_id})


@app.post("/api/followups/{followup_id}/reply")  # M12
def page_submit_answers(followup_id: str, body: dict | None = Body(default=None)):
    return forward("followups-reply", {**(body or {}), "followup_id": followup_id})


@app.get("/api/doctor/followups")  # M13: the page sends the doctor's id, as the contract requires
def page_doctor_list(request: Request):
    return forward("followups-doctor-list", query_of(request))


class ApprovalRequest(BaseModel):
    """The temporary approval service from api-contract.md 5.4."""

    entity_type: str = Field(min_length=1)
    entity_id: str = Field(min_length=1)
    decision: Literal["approve", "edit", "reject"]
    reviewer_id: str = Field(min_length=1)
    edited_fields: dict | None = None
    reason: str | None = None

    @model_validator(mode="after")
    def reject_needs_reason(self):
        if self.decision == "reject" and not self.reason:
            raise ValueError("reason is required for reject")
        return self


@app.post("/api/approvals")  # S4, only for follow-up summaries
def approvals(request: ApprovalRequest):
    if request.entity_type != "followup_summary":
        raise AppError(404, "ENTITY_NOT_FOUND", "This stub only handles followup_summary")
    answer = service.post(
        "/followups-approval",
        json={
            "followup_id": request.entity_id,
            "reviewer_id": request.reviewer_id,
            "decision": request.decision,
            "edited_fields": request.edited_fields,
        },
    )
    if answer.status_code == 404:
        raise AppError(404, "ENTITY_NOT_FOUND", "Entity not found")
    if answer.status_code != 200:  # e.g. 409 ALREADY_REVIEWED, passed on as-is
        return Response(content=answer.content, status_code=answer.status_code, media_type="application/json")
    return {
        "entity_type": request.entity_type,
        "entity_id": request.entity_id,
        "review_status": "rejected" if request.decision == "reject" else "approved",
        "reviewed_by": request.reviewer_id,
        "reviewed_at": to_text(now()),
    }
