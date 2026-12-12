import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
import logging
import os
import sys

# Ensure the gateway package directory is on sys.path whether invoked from root or gateway/
_GATEWAY_DIR = os.path.dirname(os.path.abspath(__file__))
if _GATEWAY_DIR not in sys.path:
    sys.path.insert(0, _GATEWAY_DIR)

# Load project-root .env (GEMINI_API_KEY, MEDASSIST_TTS_*, ...) without overriding real env vars
try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(os.path.dirname(_GATEWAY_DIR), ".env"), override=False)
except ImportError:
    pass

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from slowapi.errors import RateLimitExceeded

from clients.mazen_client import forward_to_mazen
from core.deps import current_user
from core.errors import AppError, register_exception_handlers
from core.logging_config import configure_logging
from core.migrate import ensure_database_migrated
from core.ownership import require_own_doctor, require_own_patient
from core.ratelimit import limiter, rate_limit_exceeded_handler
from core.security import api_key_middleware
from core.settings import load_settings
from core.startup_checks import assert_secure_configuration
from database import close_db_pool, init_db_pool
from routes import (
    audit,
    approvals,
    auth,
    briefing,
    clinical,
    doctors,
    documents,
    education,
    embed,
    internal,
    internal_svc,
    karim,
    knowledge,
    lab_explanations,
    llm,
    patients,
    search,
    transcribe,
    tts,
    uploads,
)
import uuid


async def _inline_daily_briefing_loop() -> None:
    """Idempotent 07:00 Africa/Cairo briefing generator for single-container Free-tier deploys."""
    from core.time import CAIRO_TZ, today_cairo_str
    from repositories.clinic_store import ClinicRepository
    from repositories.store import StoreRepository
    from routes import briefing

    log = logging.getLogger("medassist.scheduler")
    while True:
        try:
            now_cairo = datetime.now(CAIRO_TZ)
            if now_cairo.hour >= 7:
                today_str = today_cairo_str()
                doctors = [d for d in ClinicRepository.list_doctors() if d.get("is_accepting_bookings", True)]
                for doc in doctors:
                    doc_id = doc["doctor_id"]
                    for lang in ("ar", "en"):
                        if StoreRepository.get_cached_briefing(doc_id, today_str, lang) is None:
                            try:
                                await briefing.generate_briefing_for_doctor(doc_id, lang)
                            except Exception as exc:
                                log.warning("Inline daily briefing failed for %s (%s): %s", doc_id, lang, exc.__class__.__name__)
        except asyncio.CancelledError:
            raise
        except Exception as exc:
            log.warning("Inline daily briefing loop error: %s", exc.__class__.__name__)
        await asyncio.sleep(1800)


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = load_settings()
    configure_logging(settings.is_production)
    # Fails the start-up (instead of serving patient data) when production still uses the public dev secrets.
    assert_secure_configuration()
    if settings.database_url and settings.storage_mode != "memory":
        try:
            init_db_pool()
            ensure_database_migrated()
        except Exception as exc:
            logging.getLogger("medassist.startup").exception("Database initialization/migration failed: %s", exc.__class__.__name__)
            if settings.is_production:
                raise
    scheduler_task: asyncio.Task | None = None
    if (
        settings.database_url
        and settings.storage_mode != "memory"
        and os.getenv("MEDASSIST_JOB_MODE", "inline").strip().lower() == "inline"
        and "PYTEST_CURRENT_TEST" not in os.environ
    ):
        scheduler_task = asyncio.create_task(_inline_daily_briefing_loop())
    try:
        yield
    finally:
        if scheduler_task is not None:
            scheduler_task.cancel()
            try:
                await scheduler_task
            except asyncio.CancelledError:
                pass
        close_db_pool()


_startup_settings = load_settings()

app = FastAPI(
    title="MedAssist AI Gateway",
    description="API Gateway, Pure-Python Clinical Automation & Shared AI/TTS/Audit Services (Owner: Mahmoud)",
    version="0.3.0",
    lifespan=lifespan,
    docs_url=None if _startup_settings.is_production else "/docs",
    redoc_url=None if _startup_settings.is_production else "/redoc",
    openapi_url=None if _startup_settings.is_production else "/openapi.json",
)

app.state.limiter = limiter
app.add_exception_handler(RateLimitExceeded, rate_limit_exceeded_handler)

# Register contract-compliant exception handlers (400 INVALID_INPUT, AppError, etc.)
register_exception_handlers(app)

# Enable strict origin-allowlisted CORS (no wildcard origins with credentials)
app.add_middleware(
    CORSMiddleware,
    allow_origins=load_settings().cors_origins,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register constant-time X-MedAssist-Key middleware + request_id context
app.middleware("http")(api_key_middleware)


@app.middleware("http")
async def request_context_middleware(request: Request, call_next):
    req_id = request.headers.get("x-request-id") or f"req_{uuid.uuid4().hex[:12]}"
    try:
        import structlog  # type: ignore

        structlog.contextvars.clear_contextvars()
        structlog.contextvars.bind_contextvars(request_id=req_id)
    except ImportError:
        pass
    response = await call_next(request)
    response.headers.setdefault("X-Request-ID", req_id)
    return response

@app.get("/health")
def health_check():
    return {"status": "ok", "service": "medassist-gateway", "version": "0.3.0"}


# Register Mahmoud's Shared Services (S1–S6) & Core Patient/Briefing Routes (P1–P5)
app.include_router(tts.router)
app.include_router(llm.router)
app.include_router(embed.router)
app.include_router(approvals.router)
app.include_router(audit.router)
app.include_router(transcribe.router)
app.include_router(patients.router)
app.include_router(briefing.router)

# Register Clinic Platform Routes (Auth, Doctors, Search, Clinical Safety/Notes/Timeline, Documents/Labs)
app.include_router(auth.router)
app.include_router(doctors.router)
app.include_router(search.router)
app.include_router(clinical.router)
app.include_router(documents.router)
app.include_router(uploads.router)
app.include_router(lab_explanations.router)

# Karim: Safety Check (K1), Patient Timeline (K2), Clinical Draft Review (S4)
app.include_router(karim.router)

# Register Medical Knowledge (N1–N6, X1) & Patient Education (N7–N10, X2)
app.include_router(knowledge.router)
app.include_router(education.router)

# Internal service-to-service endpoints (Mazen <-> Gateway only)
app.include_router(internal_svc.router)

# Password + TOTP protected Internal Operations & Sandbox Console (/api/internal/*)
app.include_router(internal.router)


# ── Mazen's Endpoints Proxy (M1–M13) ──
# His Python service when MAZEN_SERVICE_URL is set, n8n otherwise (clients/mazen_client.py). A signed-in user may only
# use their own patient_id (M1–M12) or doctor_id (M13): core/ownership.py.
async def _json_body(request: Request) -> dict:
    body = await request.json() if await request.body() else {}
    if not isinstance(body, dict):
        raise AppError(400, "INVALID_INPUT", "The request body must be a JSON object")
    return body


@app.post("/api/appointments/parse-intent")
async def m1_parse_intent(request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    return await forward_to_mazen("appointments-parse-intent", body)


@app.get("/api/appointments/slots")
async def m2_slots(
    date_from: str,
    date_to: str,
    time_of_day: str = "any",
    doctor_id: str | None = None,
    _user: dict = Depends(current_user),
):
    # Free slots belong to no patient: anyone signed in may look.
    return await forward_to_mazen(
        "appointments-slots",
        {"date_from": date_from, "date_to": date_to, "time_of_day": time_of_day, "doctor_id": doctor_id},
    )


@app.post("/api/appointments")
async def m3_create_appointment(request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    return await forward_to_mazen("appointments-create", body)


@app.get("/api/appointments")
async def m4_list_appointments(request: Request, patient_id: str, status: str | None = None):
    require_own_patient(request, patient_id)
    return await forward_to_mazen("appointments-list", {"patient_id": patient_id, "status": status})


@app.delete("/api/appointments/{appointment_id}")
async def m5_cancel_appointment(appointment_id: str, request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    body["appointment_id"] = appointment_id
    return await forward_to_mazen("appointments-cancel", body)


@app.put("/api/appointments/{appointment_id}")
async def m6_reschedule_appointment(appointment_id: str, request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    body["appointment_id"] = appointment_id
    return await forward_to_mazen("appointments-reschedule", body)


@app.get("/api/patients/{patient_id}/preferences")
async def m7_get_preferences(patient_id: str, request: Request):
    require_own_patient(request, patient_id)
    return await forward_to_mazen("preferences-get", {"patient_id": patient_id})


@app.put("/api/patients/{patient_id}/preferences")
async def m8_update_preferences(patient_id: str, request: Request):
    require_own_patient(request, patient_id)
    body = await _json_body(request)
    body["patient_id"] = patient_id
    return await forward_to_mazen("preferences-update", body)


@app.get("/api/reminders")
async def m9_list_reminders(request: Request, patient_id: str, status: str | None = None, limit: int = 20):
    require_own_patient(request, patient_id)
    return await forward_to_mazen("reminders-list", {"patient_id": patient_id, "status": status, "limit": limit})


@app.post("/api/reminders/{reminder_id}/ack")
async def m10_ack_reminder(reminder_id: str, request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    body["reminder_id"] = reminder_id
    return await forward_to_mazen("reminders-ack", body)


@app.get("/api/followups/{followup_id}")
async def m11_get_followup(followup_id: str, patient_id: str, request: Request):
    require_own_patient(request, patient_id)
    return await forward_to_mazen("followups-get", {"followup_id": followup_id, "patient_id": patient_id})


@app.post("/api/followups/{followup_id}/reply")
async def m12_reply_followup(followup_id: str, request: Request):
    body = await _json_body(request)
    require_own_patient(request, body.get("patient_id"))
    body["followup_id"] = followup_id
    return await forward_to_mazen("followups-reply", body)


@app.get("/api/doctor/followups")
async def m13_doctor_followups(
    request: Request, doctor_id: str, status: str | None = None, flagged_only: bool = False, limit: int = 50
):
    require_own_doctor(request, doctor_id)
    return await forward_to_mazen(
        "followups-doctor-list",
        {"doctor_id": doctor_id, "status": status, "flagged_only": flagged_only, "limit": limit},
    )
