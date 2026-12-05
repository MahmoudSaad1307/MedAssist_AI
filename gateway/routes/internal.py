"""Password + TOTP protected Internal Operations & Sandbox Console (/api/internal/*).

Hidden from OpenAPI (`include_in_schema=False`). Every endpoint requires:
1. Authenticated admin JWT (Bearer or HttpOnly cookie), AND
2. Unlocked console session cookie (`ma_console`), issued only after verifying
   CONSOLE_PASSWORD_HASH (+ CONSOLE_TOTP_SECRET in production/staging when configured).
"""
from __future__ import annotations

import csv
import io
import time
import uuid
from typing import Any, Dict, List, Literal, Optional
from urllib.parse import urlsplit, urlunsplit

import httpx
import pyotp
from fastapi import APIRouter, BackgroundTasks, Depends, Query, Request, Response
from pydantic import BaseModel, ConfigDict, Field, SecretStr

from clients.mazen_client import get_mazen_service_url
from clients.storage_client import is_supabase_storage_enabled
from core.auth_utils import (
    CONSOLE_COOKIE,
    clear_console_cookie,
    create_access_token,
    issue_console_token,
    set_console_cookie,
    verify_console_token,
    verify_password,
)
from core.deps import roles
from core.errors import AppError
from core.flags import get_runtime_flags, reset_runtime_flags, set_runtime_flags
from core.ratelimit import limiter
from core.security import require_roles
from core.settings import load_settings
from core.time import now_cairo_iso
from database import get_db_cursor, get_pool_stats, reset_active_schema, set_active_schema
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository, _use_postgres
from routes import briefing as briefing_route
from seeds.demo import reset_sandbox_schema
from services import knowledge_service as ks
from services.medical_records import repository as lab_repo
from worker import enqueue_document_processing, sweep_stale_jobs

router = APIRouter(prefix="/api/internal", include_in_schema=False, tags=["Internal Console"])

_SANDBOX_PERSONAS: Dict[str, Dict[str, Any]] = {
    "patient": {
        "sub": "usr_pat_001",
        "role": "patient",
        "email": "patient1@synthetic.local",
        "full_name": "أحمد محمد التجريبي",
        "patient_id": "pat_001",
        "doctor_id": None,
        "preferred_language": "ar",
    },
    "doctor": {
        "sub": "usr_doc_003",
        "role": "doctor",
        "email": "dr.tarek@clinic.medassist.local",
        "full_name": "د. طارق المنصور",
        "patient_id": None,
        "doctor_id": "doc_003",
        "preferred_language": "ar",
    },
    "admin": {
        "sub": "usr_adm_001",
        "role": "admin",
        "email": "admin@clinic.medassist.local",
        "full_name": "مدير النظام التجريبي",
        "patient_id": None,
        "doctor_id": None,
        "preferred_language": "ar",
    },
}


def reset_internal_flags_store() -> None:
    reset_runtime_flags()


def require_console(request: Request) -> Dict[str, Any]:
    """Enforce admin role AND unlocked `ma_console` cookie bound to that admin."""
    admin = require_roles(request, "admin")
    claims = verify_console_token(request.cookies.get(CONSOLE_COOKIE))
    if not claims or claims.get("sub") != admin.get("sub"):
        raise AppError(403, "CONSOLE_LOCKED", "Internal console unlock required")
    return admin


class UnlockRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    password: str = ""
    totp: Optional[str] = None


class FlagsUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    tts_enabled: Optional[bool] = None
    uploads_enabled: Optional[bool] = None
    maintenance_banner: Optional[str] = Field(default=None, max_length=240)
    ai_provider: Optional[str] = Field(default=None, max_length=64)


class SandboxPersonaRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    role: Literal["patient", "doctor", "admin"]


class SandboxEndVisitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = "pat_001"
    doctor_id: str = "doc_003"
    notes: str = "Sandbox clinical end-visit verification"


class SandboxReminderRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    patient_id: str = "pat_001"
    priority: Literal["routine", "elevated", "urgent"] = "elevated"
    message: str = "Sandbox follow-up reminder check"


class SandboxBriefingRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    doctor_id: str = "doc_003"
    language: Literal["ar", "en"] = "ar"


class SweepJobsRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    max_age_minutes: int = Field(default=15, ge=1, le=1440)


def _mask_secret(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return "[NOT SET]"
    if len(val) <= 4:
        return "[SET]"
    return f"****{val[-4:]}"


def _mask_url(raw: str) -> str:
    val = (raw or "").strip()
    if not val:
        return "[NOT SET]"
    try:
        parts = urlsplit(val)
        if parts.password:
            host_part = parts.hostname or ""
            if parts.port:
                host_part = f"{host_part}:{parts.port}"
            user_part = parts.username or ""
            netloc = f"{user_part}:****@{host_part}" if user_part else f"****@{host_part}"
            return urlunsplit((parts.scheme, netloc, parts.path, parts.query, parts.fragment))
        return val
    except Exception:
        return "[SET]"


def _csv_cell(value: Any) -> str:
    text = "" if value is None else str(value)
    if text.startswith(("=", "+", "-", "@", "\t", "\r")):
        return "'" + text
    return text


@router.get("/session")
def get_console_session(request: Request, admin: dict = Depends(roles("admin"))):
    settings = load_settings()
    claims = verify_console_token(request.cookies.get(CONSOLE_COOKIE))
    unlocked = bool(claims and claims.get("sub") == admin.get("sub"))
    expires_in = 0
    if unlocked and claims and claims.get("exp"):
        expires_in = max(0, int(claims["exp"] - time.time()))
    totp_secret = settings.console_totp_secret.get_secret_value().strip()
    pw_hash = settings.console_password_hash.get_secret_value().strip()
    return {
        "unlocked": unlocked,
        "env": settings.env,
        "expires_in": expires_in,
        "requires_password": settings.is_production or bool(pw_hash),
        "requires_totp": settings.is_production or bool(totp_secret),
    }


@router.post("/unlock")
@limiter.limit("5/15minutes")
def unlock_console(
    request: Request,
    response: Response,
    req: UnlockRequest,
    admin: dict = Depends(roles("admin")),
):
    settings = load_settings()
    pw_hash = settings.console_password_hash.get_secret_value().strip()
    totp_secret = settings.console_totp_secret.get_secret_value().strip()

    if pw_hash:
        if not verify_password(req.password, pw_hash):
            StoreRepository.write_audit(
                actor=admin["sub"],
                action="console.unlock_failed",
                workflow_id="internal-console",
                entity_type="console_session",
                entity_id=admin["sub"],
            )
            raise AppError(401, "INVALID_CONSOLE_CREDENTIALS", "Invalid console password")
    elif settings.is_production:
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.unlock_failed",
            workflow_id="internal-console",
            entity_type="console_session",
            entity_id=admin["sub"],
        )
        raise AppError(503, "CONSOLE_NOT_CONFIGURED", "Internal console password is not configured")

    if totp_secret:
        code = (req.totp or "").strip()
        if not code or not pyotp.TOTP(totp_secret).verify(code, valid_window=1):
            StoreRepository.write_audit(
                actor=admin["sub"],
                action="console.unlock_failed",
                workflow_id="internal-console",
                entity_type="console_session",
                entity_id=admin["sub"],
            )
            raise AppError(401, "INVALID_CONSOLE_CREDENTIALS", "Invalid console TOTP code")
    elif settings.is_production:
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.unlock_failed",
            workflow_id="internal-console",
            entity_type="console_session",
            entity_id=admin["sub"],
        )
        raise AppError(503, "CONSOLE_NOT_CONFIGURED", "Internal console TOTP is not configured")

    ttl = 1800
    token = issue_console_token(admin["sub"], ttl_seconds=ttl)
    set_console_cookie(response, token, ttl_seconds=ttl)
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.unlocked",
        workflow_id="internal-console",
        entity_type="console_session",
        entity_id=admin["sub"],
    )
    return {"unlocked": True, "expires_in": ttl, "env": settings.env}


@router.post("/lock")
def lock_console(response: Response, admin: dict = Depends(roles("admin"))):
    clear_console_cookie(response)
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.locked",
        workflow_id="internal-console",
        entity_type="console_session",
        entity_id=admin["sub"],
    )
    return {"unlocked": False}


@router.get("/health")
async def internal_health(_admin: dict = Depends(require_console)):
    settings = load_settings()

    # Postgres health & latency
    db_status: Dict[str, Any] = {"mode": "postgres" if _use_postgres() else "memory", "ok": True}
    if _use_postgres():
        t0 = time.perf_counter()
        try:
            with get_db_cursor() as cur:
                cur.execute("SELECT 1")
            db_status["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
            db_status["pool"] = get_pool_stats()
        except Exception as exc:
            db_status["ok"] = False
            db_status["error"] = exc.__class__.__name__

    # Mazen service health & latency
    mazen_url = get_mazen_service_url()
    mazen_status: Dict[str, Any] = {"configured": bool(mazen_url), "ok": False}
    if mazen_url:
        t0 = time.perf_counter()
        try:
            async with httpx.AsyncClient(timeout=3.0) as client:
                resp = await client.get(f"{mazen_url}/health")
            mazen_status["ok"] = resp.status_code == 200
            mazen_status["status_code"] = resp.status_code
            mazen_status["latency_ms"] = round((time.perf_counter() - t0) * 1000, 2)
        except Exception as exc:
            mazen_status["error"] = exc.__class__.__name__

    return {
        "env": settings.env,
        "is_production": settings.is_production,
        "timestamp": now_cairo_iso(),
        "database": db_status,
        "storage": {
            "mode": "supabase" if is_supabase_storage_enabled() else "memory",
            "phi_bucket": settings.supabase_phi_bucket,
            "public_bucket": settings.supabase_public_bucket,
        },
        "mazen": mazen_status,
        "ai": {
            "ai_mode": settings.ai_mode,
            "tts_mode": settings.tts_mode,
            "knowledge_mode": settings.knowledge_mode,
            "model_name": settings.model_name,
            "llm_configured": bool(settings.llm_api_key.get_secret_value().strip()),
        },
    }


@router.get("/config")
def internal_config(_admin: dict = Depends(require_console)):
    settings = load_settings()
    redacted: Dict[str, Any] = {}
    for field_name in settings.__class__.model_fields:
        val = getattr(settings, field_name)
        if isinstance(val, SecretStr):
            redacted[field_name] = _mask_secret(val.get_secret_value())
        elif any(tok in field_name for tok in ("key", "secret", "password", "token")) and isinstance(val, str):
            redacted[field_name] = _mask_secret(val)
        elif field_name.endswith("_url") and isinstance(val, str):
            redacted[field_name] = _mask_url(val)
        else:
            redacted[field_name] = val
    return {"config": redacted, "sandbox_personas": list(_SANDBOX_PERSONAS.values())}


@router.get("/flags")
def get_flags(_admin: dict = Depends(require_console)):
    return {"flags": get_runtime_flags()}


@router.put("/flags")
def update_flags(req: FlagsUpdateRequest, admin: dict = Depends(require_console)):
    updated = set_runtime_flags(req.model_dump(exclude_none=True), admin["sub"])
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.flags_updated",
        workflow_id="internal-console",
        entity_type="app_flags",
        entity_id="global",
    )
    return {"flags": updated}


@router.post("/sandbox/reset")
def sandbox_reset(admin: dict = Depends(require_console)):
    if _use_postgres():
        result = reset_sandbox_schema()
    else:
        from repositories.store import reset_memory_store

        reset_memory_store()
        result = {"schema": "sandbox", "status": "seeded", "mode": "memory"}
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.sandbox_reset",
        workflow_id="internal-console",
        entity_type="schema",
        entity_id="sandbox",
    )
    return result


@router.post("/sandbox/persona")
def sandbox_switch_persona(req: SandboxPersonaRequest, admin: dict = Depends(require_console)):
    persona = dict(_SANDBOX_PERSONAS[req.role])
    token_claims = {**persona, "schema": "sandbox"}
    token = create_access_token(token_claims, expires_seconds=1800)
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.sandbox_persona_issued",
        workflow_id="internal-console",
        entity_type="user",
        entity_id=persona["sub"],
    )
    return {
        "access_token": token,
        "token_type": "bearer",
        "schema": "sandbox",
        "user": {
            "user_id": persona["sub"],
            "role": persona["role"],
            "email": persona["email"],
            "full_name": persona["full_name"],
            "patient_id": persona["patient_id"],
            "doctor_id": persona["doctor_id"],
            "preferred_language": persona["preferred_language"],
        },
    }


@router.post("/sandbox/end-visit")
def sandbox_end_visit(req: SandboxEndVisitRequest, admin: dict = Depends(require_console)):
    token = set_active_schema("sandbox")
    try:
        review = ClinicRepository.add_review_item(
            {
                "entity_type": "visit_summary",
                "entity_id": f"vis_{uuid.uuid4().hex[:8]}",
                "patient_id": req.patient_id,
                "doctor_id": req.doctor_id,
                "title": "Sandbox End-Visit Trigger",
                "summary": req.notes,
                "status": "pending",
                "priority": "routine",
            }
        )
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.sandbox_end_visit",
            workflow_id="internal-console",
            entity_type="visit_summary",
            entity_id=review["item_id"],
        )
        return {"schema": "sandbox", "status": "created", "review_item": review}
    finally:
        reset_active_schema(token)


@router.post("/sandbox/fire-reminder")
def sandbox_fire_reminder(req: SandboxReminderRequest, admin: dict = Depends(require_console)):
    token = set_active_schema("sandbox")
    try:
        alert = ClinicRepository.add_alert(
            {
                "source": "sandbox_console",
                "patient_id": req.patient_id,
                "doctor_id": "doc_003",
                "priority": req.priority,
                "reason_ar": req.message,
                "reason_en": req.message,
            }
        )
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.sandbox_fire_reminder",
            workflow_id="internal-console",
            entity_type="alert",
            entity_id=alert["alert_id"],
        )
        return {"schema": "sandbox", "status": "fired", "alert": alert}
    finally:
        reset_active_schema(token)


@router.post("/sandbox/generate-briefing")
async def sandbox_generate_briefing(req: SandboxBriefingRequest, admin: dict = Depends(require_console)):
    token = set_active_schema("sandbox")
    try:
        result = await briefing_route.generate_briefing_for_doctor(req.doctor_id, req.language)
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.sandbox_briefing",
            workflow_id="internal-console",
            entity_type="doctor",
            entity_id=req.doctor_id,
        )
        return {"schema": "sandbox", "briefing": result}
    finally:
        reset_active_schema(token)


@router.get("/jobs")
def list_jobs(limit: int = Query(default=50, ge=1, le=200), _admin: dict = Depends(require_console)):
    med_jobs: List[Dict[str, Any]] = []
    know_jobs: List[Dict[str, Any]] = []

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT document_id, category, status, processing_step, error_message, uploaded_at, updated_at
                FROM medical_documents
                ORDER BY COALESCE(updated_at, uploaded_at) DESC
                LIMIT %s
                """,
                (limit,),
            )
            for row in cur.fetchall():
                item = dict(row)
                for k in ("uploaded_at", "updated_at"):
                    if item.get(k) and hasattr(item[k], "isoformat"):
                        item[k] = item[k].isoformat()
                item["kind"] = "medical_document"
                med_jobs.append(item)

            cur.execute(
                """
                SELECT document_id, topic, status, error_message, created_at, updated_at
                FROM knowledge_documents
                ORDER BY COALESCE(updated_at, created_at) DESC
                LIMIT %s
                """,
                (limit,),
            )
            for row in cur.fetchall():
                item = dict(row)
                for k in ("created_at", "updated_at"):
                    if item.get(k) and hasattr(item[k], "isoformat"):
                        item[k] = item[k].isoformat()
                item["kind"] = "knowledge_document"
                know_jobs.append(item)
    else:
        for doc in list(lab_repo.DOC_MEM_STORE.values())[:limit]:
            med_jobs.append(
                {
                    "document_id": doc.get("document_id"),
                    "category": doc.get("category"),
                    "status": doc.get("status"),
                    "processing_step": doc.get("processing_step"),
                    "error_message": doc.get("error_message"),
                    "uploaded_at": doc.get("uploaded_at"),
                    "updated_at": doc.get("updated_at"),
                    "kind": "medical_document",
                }
            )
        klist = ks.list_documents({"limit": limit})
        for kdoc in klist.get("documents", []):
            know_jobs.append(
                {
                    "document_id": kdoc.get("document_id"),
                    "topic": kdoc.get("topic"),
                    "status": kdoc.get("status"),
                    "error_message": kdoc.get("error_message"),
                    "created_at": kdoc.get("created_at"),
                    "updated_at": kdoc.get("updated_at"),
                    "kind": "knowledge_document",
                }
            )

    return {"medical_documents": med_jobs, "knowledge_documents": know_jobs}


@router.post("/jobs/sweep")
def run_jobs_sweep(req: SweepJobsRequest, admin: dict = Depends(require_console)):
    result = sweep_stale_jobs(max_age_minutes=req.max_age_minutes)
    StoreRepository.write_audit(
        actor=admin["sub"],
        action="console.jobs_swept",
        workflow_id="internal-console",
        entity_type="worker",
        entity_id="sweep_stale_jobs",
    )
    return result


@router.post("/jobs/{document_id}/retry", status_code=202)
def retry_job(
    document_id: str,
    background_tasks: BackgroundTasks,
    admin: dict = Depends(require_console),
):
    doc = lab_repo.get_document(document_id)
    if doc is not None:
        lab_repo.update_document(
            document_id,
            status="uploaded",
            processing_step="queued",
            error_message=None,
        )
        enqueue_document_processing(document_id, actor=admin["sub"], background_tasks=background_tasks)
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.job_retried",
            workflow_id="internal-console",
            entity_type="medical_document",
            entity_id=document_id,
        )
        return {"status": "queued", "kind": "medical_document", "document_id": document_id}

    try:
        res = ks.reingest_document({"document_id": document_id, "actor": admin["sub"]})
        StoreRepository.write_audit(
            actor=admin["sub"],
            action="console.job_retried",
            workflow_id="internal-console",
            entity_type="knowledge_document",
            entity_id=document_id,
        )
        return {"status": "queued", "kind": "knowledge_document", "document_id": document_id, "result": res}
    except AppError:
        raise AppError(404, "NOT_FOUND", f"Job document '{document_id}' not found")


@router.get("/ai-runs")
def list_ai_runs(
    limit: int = Query(default=100, ge=1, le=500),
    workflow_id: Optional[str] = None,
    _admin: dict = Depends(require_console),
):
    logs = StoreRepository.list_audit_logs(limit=limit)
    runs = [
        item
        for item in logs
        if (item.get("model") or item.get("prompt_version") or str(item.get("action", "")).startswith("llm"))
        and (not workflow_id or item.get("workflow_id") == workflow_id)
    ]
    return {"runs": runs}


@router.get("/audit")
def list_audit_events(
    actor: Optional[str] = None,
    action: Optional[str] = None,
    workflow_id: Optional[str] = None,
    limit: int = Query(default=200, ge=1, le=500),
    export_format: Literal["json", "csv"] = Query(default="json", alias="format"),
    _admin: dict = Depends(require_console),
):
    logs = StoreRepository.list_audit_logs(limit=limit)
    filtered = [
        item
        for item in logs
        if (not actor or actor.lower() in str(item.get("actor", "")).lower())
        and (not action or action.lower() in str(item.get("action", "")).lower())
        and (not workflow_id or workflow_id.lower() in str(item.get("workflow_id", "")).lower())
    ]

    if export_format == "csv":
        buf = io.StringIO()
        writer = csv.writer(buf)
        writer.writerow(
            ["audit_id", "logged_at", "actor", "action", "workflow_id", "entity_type", "entity_id", "model", "prompt_version"]
        )
        for row in filtered:
            writer.writerow(
                [
                    _csv_cell(row.get("audit_id")),
                    _csv_cell(row.get("logged_at")),
                    _csv_cell(row.get("actor")),
                    _csv_cell(row.get("action")),
                    _csv_cell(row.get("workflow_id")),
                    _csv_cell(row.get("entity_type")),
                    _csv_cell(row.get("entity_id")),
                    _csv_cell(row.get("model")),
                    _csv_cell(row.get("prompt_version")),
                ]
            )
        return Response(
            content=buf.getvalue(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="medassist_audit_log.csv"'},
        )

    return {"events": filtered, "total": len(filtered)}
