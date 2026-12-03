"""MedAssist AI, Mazen's service: appointments, reminders and follow-ups (endpoints M1–M13).

The gateway calls these endpoints with exactly the shapes in api-contract.md Part 3.
Start it with:  uv run uvicorn app.main:app --port 8100 --workers 1
"""

import logging
import secrets
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, Header

from app import (
    appointment_automation,
    db,
    follow_up_automation,
    medication_reminders,
    reminder_format_router,
)
from app.config import settings
from app.doctors import sync_doctors
from app.errors import AppError, add_error_handlers
from app.jobs import start_jobs
from app.seed import add_future_slots

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


def check_key(x_medassist_key: str | None = Header(default=None)) -> None:
    """Every call must carry the shared key in X-MedAssist-Key, or it gets 401 UNAUTHORIZED."""
    sent = (x_medassist_key or "").encode()
    if not secrets.compare_digest(sent, settings.medassist_key.encode()):
        raise AppError(401, "UNAUTHORIZED", "Missing or wrong key")


@asynccontextmanager
async def lifespan(app: FastAPI):
    db.check_database_url(settings.database_url, settings.database_schema)
    db.check_team_schema(settings.database_schema, settings.team_schema)
    db.ensure_schema(settings.database_url, settings.database_schema)  # shared database: its own schema, once
    db.migrate(settings.database_url, settings.database_schema)  # table changes this database hasn't had yet
    db.open_pool()
    db.verify_schema(settings.database_schema)
    sync_doctors()
    add_future_slots()
    scheduler = start_jobs() if settings.run_jobs else None
    yield
    if scheduler:
        scheduler.shutdown()
    db.close_pool()


app = FastAPI(title="MedAssist AI: Mazen's service (M1–M13)", lifespan=lifespan)
add_error_handlers(app)

# One router per workflow from the team plan.
for workflow in (appointment_automation, reminder_format_router, medication_reminders, follow_up_automation):
    app.include_router(workflow.router, dependencies=[Depends(check_key)])


@app.get("/health")
def health():
    return {"status": "ok"}
