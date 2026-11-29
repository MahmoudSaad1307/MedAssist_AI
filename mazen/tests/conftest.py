"""Test setup: a separate test database, the service with its scheduled jobs off, and the gateway stub
wired in, in-process. Needs Postgres running:  docker compose up -d postgres
"""

import os
from pathlib import Path

import psycopg
import pytest
from pydantic_settings import BaseSettings, SettingsConfigDict


class LocalSettings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")
    database_url: str


MAIN_DATABASE_URL = LocalSettings().database_url
TEST_DATABASE_URL = MAIN_DATABASE_URL.rsplit("/", 1)[0] + "/medassist_test"
TEST_KEY = "test-key"

# These must be set before the app is imported, because its settings are read at import time.
os.environ.update(
    {
        "DATABASE_URL": TEST_DATABASE_URL,
        "MEDASSIST_KEY": TEST_KEY,
        "GATEWAY_URL": "http://gateway-stub",
        "RUN_JOBS": "false",
        "MAZEN_SERVICE_URL": "http://mazen-service",
        "PUBLIC_URL": "http://gateway-stub",
        "ALLOWED_ORIGIN": "http://localhost:3000",
        "DEMO_DOCTOR_ID": "doc_003",
        "LLM_API_KEY": "",  # tests always use the fake AI, never the real model in .env
        "LLM_BASE_URL": "",
        "MODEL_NAME": "",
    }
)

from fastapi.testclient import TestClient  # noqa: E402

from app import gateway  # noqa: E402
from app.main import app  # noqa: E402
from gateway_stub import main as stub  # noqa: E402

SQL_FILES = sorted((Path(__file__).parent.parent / "sql").glob("*.sql"))


def rebuild_test_database() -> None:
    with psycopg.connect(MAIN_DATABASE_URL, autocommit=True) as admin:
        if admin.execute("SELECT 1 FROM pg_database WHERE datname = 'medassist_test'").fetchone() is None:
            admin.execute("CREATE DATABASE medassist_test")
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as conn:
        conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
        for sql_file in SQL_FILES:
            conn.execute(sql_file.read_text())


@pytest.fixture(scope="session")
def client():
    """The service, called the way the gateway calls it (with the key)."""
    rebuild_test_database()
    with TestClient(app, headers={"X-MedAssist-Key": TEST_KEY}) as service_client:
        gateway.http = TestClient(stub.app)  # the service's gateway calls go to the stub
        stub.service = service_client  # and the stub's page-side calls come back to the service
        yield service_client


@pytest.fixture(scope="session")
def page(client):
    """The gateway stub, called the way the web page calls it."""
    return TestClient(stub.app)


@pytest.fixture(autouse=True)
def fresh_data(client):
    """Every test starts with no bookings, reminders, follow-ups or preferences, and the AI up."""
    with psycopg.connect(TEST_DATABASE_URL, autocommit=True) as conn:
        conn.execute("TRUNCATE followup_answers, followups, reminders, appointments, patient_preferences")
    stub.ai_switch["down"] = False
    stub.AUDIT_LOG.clear()
