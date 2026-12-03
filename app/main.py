"""FastAPI application entry point.

Run (from the project root, with the virtual environment active):
    uvicorn app.main:app --reload
Then open http://127.0.0.1:8000/docs
"""
from __future__ import annotations

import logging
import time
import uuid
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.staticfiles import StaticFiles

from app import db, metrics
from app.api import admin, page_routes, webhooks
from app.config import settings
from app.errors import install_error_handlers
from app.logging_config import setup_logging
from app.storage import storage_root

setup_logging()
log = logging.getLogger("medassist")


@asynccontextmanager
async def lifespan(app: FastAPI):
    log.info("MedAssist AI starting (env=%s, tz=%s)", settings.APP_ENV, settings.APP_TIMEZONE)
    if not settings.MEDASSIST_API_KEY:
        log.error("MEDASSIST_API_KEY is empty: every request will get 401. Set it in .env")
    if not settings.llm_configured:
        log.warning("GROQ_API_KEY is empty: AI endpoints will answer 503 AI_UNAVAILABLE")
    if not settings.embeddings_configured:
        log.warning("EMBEDDING_API_KEY is empty: knowledge search/ingestion will answer 503 AI_UNAVAILABLE")
    db.init_pool()
    status = db.ping()
    if status["database"] != "ok":
        log.error("Database check: %s. See README section 'Database'.", status["database"])
    elif not status["pgvector"]:
        log.error("pgvector extension missing: run  python scripts/migrate.py")
    else:
        log.info("Database OK (pgvector enabled)")
    yield
    db.close_pool()
    log.info("MedAssist AI stopped")


DESCRIPTION = """
Python implementation of the **MedAssist AI API contract v0.1** (no n8n, no local models).

**How to use this page**
1. Click **Authorize** (top right) and paste the value of `MEDASSIST_API_KEY` from your `.env`.
2. Open an endpoint, click **Try it out**, edit the example body, click **Execute**.

**Three groups of routes**
* `/webhook/<path>` - exactly the contract's webhook input/output (what n8n used to serve).
* `/api/...` page routes - the "Page calls" column of the contract appendix.
* `/api/tts|llm|embed|approvals|audit|transcribe` - shared services S1-S6.

Routes marked **ADDITION** are not in contract v0.1 (see CONTRACT_NOTES.md). Synthetic data only.
"""

app = FastAPI(title="MedAssist AI", version="0.1.0", description=DESCRIPTION, lifespan=lifespan,
              swagger_ui_parameters={"persistAuthorization": True, "displayRequestDuration": True})

install_error_handlers(app)


@app.middleware("http")
async def access_log(request: Request, call_next):
    """Logs method, path, status and duration. Never the body (privacy rule 2.7)."""
    request_id = uuid.uuid4().hex[:8]
    start = time.perf_counter()
    response = await call_next(request)
    ms = (time.perf_counter() - start) * 1000
    if request.url.path.startswith("/webhook/"):
        metrics.record_request(request.url.path.rsplit("/", 1)[-1], ms)
    if not request.url.path.startswith(("/docs", "/openapi.json", "/favicon")):
        log.info("[%s] %s %s -> %s (%.0f ms)", request_id, request.method, request.url.path, response.status_code, ms)
    response.headers["X-Request-ID"] = request_id
    return response


app.include_router(admin.health_router)
app.include_router(webhooks.webhook_router)
app.include_router(webhooks.service_router)
app.include_router(page_routes.router)
app.include_router(admin.router)
app.mount("/files", StaticFiles(directory=str(storage_root())), name="files")


@app.get("/", include_in_schema=False)
async def root():
    return {"name": "MedAssist AI", "docs": "/docs", "health": "/health"}
