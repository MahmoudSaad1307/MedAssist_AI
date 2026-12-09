"""Unit tests for Phase 5 Mazen hardening (runnable without live Postgres)."""
from __future__ import annotations

import os
import sys
from datetime import date, datetime, time, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

import pytest

# Provide minimal test config before importing app modules when running with --noconftest.
os.environ.setdefault("DATABASE_URL", "postgresql://user:pass@localhost:5432/medassist_test")
os.environ.setdefault("MEDASSIST_KEY", "test-key")
os.environ.setdefault("GATEWAY_URL", "http://gateway.internal")
os.environ.setdefault("RUN_JOBS", "false")

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from app import db, doctors, follow_up_automation, gateway, seed  # noqa: E402
from app.config import settings  # noqa: E402

CAIRO = ZoneInfo("Africa/Cairo")


def test_check_database_url_accepts_neon_pooler_and_direct():
    pooled = "postgresql://u:p@ep-cool-123-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    direct = "postgresql://u:p@ep-cool-123.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    db.check_database_url(pooled, "mazen")
    db.check_database_url(direct, "mazen")
    with pytest.raises(RuntimeError, match="PostgreSQL"):
        db.check_database_url("mysql://localhost/db", "mazen")


def test_sync_doctors_skips_demo_fallback_in_production(monkeypatch):
    called = []
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(doctors, "team_doctors", lambda: None)
    monkeypatch.setattr(db, "transaction", lambda: called.append(True))

    doctors.sync_doctors()
    assert called == []


def test_add_future_slots_respects_schedule_and_time_off(monkeypatch):
    inserted: list[tuple] = []

    class FakeCursor:
        def executemany(self, _sql, rows):
            inserted.extend(rows)

    class FakeConn:
        def cursor(self):
            return FakeCursor()

    class FakeTx:
        def __enter__(self):
            return FakeConn()

        def __exit__(self, *args):
            return False

    target = date(2026, 12, 7)  # Monday -> weekday() == 0
    monkeypatch.setattr(settings, "app_env", "production")
    monkeypatch.setattr(seed, "DAYS_AHEAD", 1)
    monkeypatch.setattr(seed, "bookable_doctors", lambda: [{"doctor_id": "doc_100"}])
    monkeypatch.setattr(
        seed,
        "_load_schedules",
        lambda _ids: (
            {"doc_100": [{"doctor_id": "doc_100", "weekday": 0, "start_time": time(9, 0), "end_time": time(10, 30), "slot_minutes": 30}]},
            {"doc_100": [{"doctor_id": "doc_100", "start_at": datetime(2026, 12, 7, 9, 30, tzinfo=CAIRO), "end_at": datetime(2026, 12, 7, 10, 0, tzinfo=CAIRO)}]},
        ),
    )
    monkeypatch.setattr(db, "transaction", lambda: FakeTx())

    seed.add_future_slots(today=target)
    slot_ids = [row[0] for row in inserted]
    assert slot_ids == ["slot_20261207_0900_doc_100", "slot_20261207_1000_doc_100"]


def test_alert_doctor_forwards_to_gateway(monkeypatch):
    sent = {}

    def fake_alert(patient_id, doctor_id, followup_id, flag_reason=None):
        sent.update(
            {
                "patient_id": patient_id,
                "doctor_id": doctor_id,
                "followup_id": followup_id,
                "flag_reason": flag_reason,
            }
        )

    monkeypatch.setattr(gateway, "alert_doctor", fake_alert)
    follow_up_automation.alert_doctor("fu_0001", "doc_003", patient_id="pat_009", flag_reason="chest pain")
    assert sent == {
        "patient_id": "pat_009",
        "doctor_id": "doc_003",
        "followup_id": "fu_0001",
        "flag_reason": "chest pain",
    }
