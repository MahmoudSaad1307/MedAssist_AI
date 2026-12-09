import asyncio
from contextlib import asynccontextmanager
from datetime import datetime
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

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from clients.mazen_client import forward_to_mazen
from core.errors import AppError, register_exception_handlers
from core.ownership import require_own_doctor, require_own_patient
from clients.n8n_client import forward_to_n8n
from core.security import api_key_middleware
from core.time import CAIRO_TZ
from routes import audit, approvals, auth, briefing, clinical, doctors, documents, embed, llm, patients, search, transcribe, tts


async def _daily_briefing_scheduler_loop():
    """
    Lightweight background cron loop that checks every 60s whether it is 07:00 in
    Africa/Cairo (+02:00) and generates the daily briefing for active doctors.
    """
    last_triggered_date: str | None = None
    while True:
        try:
            now_cairo = datetime.now(CAIRO_TZ)
            date_str = now_cairo.strftime("%Y-%m-%d")
            if now_cairo.hour == 7 and now_cairo.minute == 0 and last_triggered_date != date_str:
                await briefing.generate_briefing_for_doctor("doc_003", "ar")
                await briefing.generate_briefing_for_doctor("doc_003", "en")
                last_triggered_date = date_str
        except Exception:
            pass
        await asyncio.sleep(60)


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = asyncio.create_task(_daily_briefing_scheduler_loop())
    try:
        yield
    finally:
        task.cancel()


app = FastAPI(
    title="MedAssist AI Gateway",
    description="API Gateway, Pure-Python Clinical Automation & Shared AI/TTS/Audit Services (Owner: Mahmoud)",
    version="0.3.0",
    lifespan=lifespan,
)

# Register contract-compliant exception handlers (400 INVALID_INPUT, AppError, etc.)
register_exception_handlers(app)

# Enable CORS for the Vite frontend
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Register constant-time X-MedAssist-Key middleware
app.middleware("http")(api_key_middleware)

AUDIO_STORE_DIR = os.path.join(os.path.dirname(__file__), "audio_store")
os.makedirs(AUDIO_STORE_DIR, exist_ok=True)
app.mount("/audio", StaticFiles(directory=AUDIO_STORE_DIR), name="audio")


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
async def m2_slots(date_from: str, date_to: str, time_of_day: str = "any", doctor_id: str | None = None):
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


# ── Nourhan's Endpoints Proxy (N1–N10) ──
@app.post("/api/knowledge/search")
async def n1_knowledge_search(request: Request):
    return await forward_to_n8n("knowledge-search", await request.json())


@app.post("/api/knowledge/documents")
async def n2_knowledge_doc_create(request: Request):
    return await forward_to_n8n("knowledge-documents-create", await request.json())


@app.get("/api/knowledge/documents")
async def n3_knowledge_doc_list(status: str | None = None, topic: str | None = None, limit: int = 50):
    return await forward_to_n8n("knowledge-documents-list", {"status": status, "topic": topic, "limit": limit})


@app.get("/api/knowledge/documents/{document_id}")
async def n4_knowledge_doc_get(document_id: str):
    return await forward_to_n8n("knowledge-documents-get", {"document_id": document_id})


@app.delete("/api/knowledge/documents/{document_id}")
async def n5_knowledge_doc_delete(document_id: str):
    return await forward_to_n8n("knowledge-documents-delete", {"document_id": document_id})


@app.post("/api/knowledge/documents/{document_id}/reingest")
async def n6_knowledge_doc_reingest(document_id: str):
    return await forward_to_n8n("knowledge-documents-reingest", {"document_id": document_id})


@app.get("/api/education")
async def n7_education_list(audience: str = "patient", topic: str | None = None, language: str | None = None):
    return await forward_to_n8n("education-list", {"audience": audience, "topic": topic, "language": language})


@app.get("/api/education/pending")
async def n10_education_pending(language: str | None = None, limit: int = 50):
    return await forward_to_n8n("education-pending-list", {"language": language, "limit": limit})


@app.get("/api/education/{content_id}")
async def n8_education_get(content_id: str, audience: str = "patient"):
    return await forward_to_n8n("education-get", {"content_id": content_id, "audience": audience})


@app.post("/api/education/generate")
async def n9_education_generate(request: Request):
    return await forward_to_n8n("education-generate", await request.json())


# Karim: safety check (K1), timeline (K2), review of clinical drafts (S4)
from routes import karim as karim_routes  # noqa: E402

app.include_router(karim_routes.router)