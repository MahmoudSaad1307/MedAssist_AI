"""Postgres-only durable background jobs via Procrastinate, plus stale-job sweeper & daily cron."""
from __future__ import annotations

import asyncio
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta
import logging
import os
from typing import Any, Optional

from core.settings import load_settings
from core.time import CAIRO_TZ, now_cairo_iso
from database import close_db_pool, get_db_cursor, init_db_pool
from repositories.store import _use_postgres
from services.medical_records import repository as lab_repo

log = logging.getLogger("medassist.worker")

_WORKER_EXECUTOR = ThreadPoolExecutor(max_workers=2, thread_name_prefix="durable_inline")


def _job_mode() -> str:
    configured = os.getenv("MEDASSIST_JOB_MODE", "").strip().lower()
    if configured in ("procrastinate", "inline"):
        return configured
    settings = load_settings()
    if settings.is_production and _use_postgres():
        return "procrastinate"
    return "inline"


def get_procrastinate_app():
    """Build Procrastinate App bound to Postgres (psycopg3). Raises cleanly if procrastinate unavailable."""
    import procrastinate  # type: ignore

    db_url = load_settings().database_url
    if not db_url:
        raise RuntimeError("DATABASE_URL is required for Procrastinate worker")

    app = procrastinate.App(
        connector=procrastinate.PsycopgConnector(conninfo=db_url),
    )

    @app.task(name="process_medical_document", queue="documents", retry=procrastinate.RetryStrategy(max_attempts=3))
    async def process_medical_document_task(document_id: str, actor: str = "worker") -> None:
        from services.medical_records.processing import process_document

        await process_document(document_id, actor)

    @app.task(name="ingest_knowledge_document", queue="knowledge", retry=procrastinate.RetryStrategy(max_attempts=3))
    async def ingest_knowledge_document_task(document_id: str) -> None:
        from services import knowledge_service

        await asyncio.to_thread(knowledge_service.ingest_document, document_id)

    @app.periodic(cron="*/5 * * * *")
    @app.task(name="sweep_stale_jobs", queue="maintenance")
    async def sweep_stale_jobs_task(timestamp: int) -> None:
        sweep_stale_jobs(max_age_minutes=15)

    @app.periodic(cron="0 5 * * *")  # 05:00 UTC == 07:00 Africa/Cairo (+02:00)
    @app.task(name="daily_briefings_cron", queue="maintenance")
    async def daily_briefings_cron_task(timestamp: int) -> None:
        await run_daily_briefings()

    return app


def sweep_stale_jobs(max_age_minutes: int = 15) -> dict[str, int]:
    """Reset documents stuck in intermediate processing states longer than `max_age_minutes` to 'failed'."""
    cutoff_dt = datetime.now(CAIRO_TZ) - timedelta(minutes=max_age_minutes)
    med_reset = 0
    kdoc_reset = 0

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                UPDATE medical_documents
                SET status = 'failed',
                    processing_step = 'failed',
                    error_message = COALESCE(error_message, 'PROCESSING_TIMEOUT'),
                    updated_at = NOW()
                WHERE status = 'processing'
                  AND COALESCE(updated_at, uploaded_at) < %s
                """,
                (cutoff_dt,),
            )
            med_reset = cur.rowcount

            cur.execute(
                """
                UPDATE knowledge_documents
                SET status = 'failed',
                    error_message = COALESCE(error_message, 'INGESTION_TIMEOUT'),
                    updated_at = NOW()
                WHERE status IN ('extracting', 'chunking', 'embedding')
                  AND updated_at < %s
                """,
                (cutoff_dt,),
            )
            kdoc_reset = cur.rowcount
    else:
        for doc in lab_repo.DOC_MEM_STORE.values():
            if doc.get("status") != "processing":
                continue
            ts_raw = doc.get("updated_at") or doc.get("uploaded_at")
            if not ts_raw:
                continue
            try:
                ts = datetime.fromisoformat(str(ts_raw))
                if ts.tzinfo is None:
                    ts = ts.replace(tzinfo=CAIRO_TZ)
                if ts < cutoff_dt:
                    doc["status"] = "failed"
                    doc["processing_step"] = "failed"
                    doc["error_message"] = doc.get("error_message") or "PROCESSING_TIMEOUT"
                    med_reset += 1
            except ValueError:
                continue

    return {"medical_documents_reset": med_reset, "knowledge_documents_reset": kdoc_reset}


async def run_daily_briefings() -> int:
    """Generate AR + EN daily briefings for every active doctor accepting bookings."""
    from repositories.clinic_store import ClinicRepository
    from routes import briefing

    doctors = [d for d in ClinicRepository.list_doctors() if d.get("is_accepting_bookings", True)]
    count = 0
    for doc in doctors:
        doctor_id = doc["doctor_id"]
        for lang in ("ar", "en"):
            try:
                await briefing.generate_briefing_for_doctor(doctor_id, lang)
                count += 1
            except Exception as exc:
                log.warning("Daily briefing failed for %s (%s): %s", doctor_id, lang, exc.__class__.__name__)
    return count


def enqueue_document_processing(
    document_id: str,
    actor: str = "system",
    background_tasks: Any = None,
) -> None:
    """Enqueue durable Procrastinate task in worker mode, else run via FastAPI BackgroundTasks."""
    if _job_mode() == "procrastinate":
        try:
            app = get_procrastinate_app()
            with app.open():
                app.tasks["process_medical_document"].defer(document_id=document_id, actor=actor)
            return
        except Exception as exc:
            log.error("Failed to enqueue process_medical_document (%s); falling back inline", exc.__class__.__name__)
            if load_settings().is_production:
                raise

    from services.medical_records.processing import process_document

    if background_tasks is not None:
        background_tasks.add_task(process_document, document_id, actor)
    else:
        _WORKER_EXECUTOR.submit(lambda: asyncio.run(process_document(document_id, actor)))


def enqueue_knowledge_ingest(document_id: str) -> None:
    """Enqueue durable Procrastinate task in worker mode, else submit to local executor."""
    if _job_mode() == "procrastinate":
        try:
            app = get_procrastinate_app()
            with app.open():
                app.tasks["ingest_knowledge_document"].defer(document_id=document_id)
            return
        except Exception as exc:
            log.error("Failed to enqueue ingest_knowledge_document (%s); falling back inline", exc.__class__.__name__)
            if load_settings().is_production:
                raise

    from services import knowledge_service

    knowledge_service._executor.submit(knowledge_service.ingest_document, document_id)


def run_worker() -> None:
    """Entrypoint for `python -m worker` Render background worker service."""
    settings = load_settings()
    if settings.database_url:
        init_db_pool()
    try:
        app = get_procrastinate_app()
        with app.open():
            try:
                app.schema_manager.apply_schema()
            except Exception as exc:
                log.info("Procrastinate schema check skipped/applied: %s", exc.__class__.__name__)
            app.run_worker(queues=["documents", "knowledge", "maintenance"])
    finally:
        close_db_pool()


if __name__ == "__main__":
    run_worker()
