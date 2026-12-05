"""Phase 2 Persistence, Connection Pooling, Alembic & Sandbox Schema Tests."""
from __future__ import annotations

from contextlib import contextmanager
import os
import subprocess
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

import database  # noqa: E402
from repositories import clinic_store, store  # noqa: E402
from seeds import demo as demo_seed  # noqa: E402
from services.medical_records import repository as lab_repo  # noqa: E402


class _FakeCursor:
    def __init__(self, responses=None):
        self.queries: list[tuple[str, object]] = []
        self._responses = list(responses or [])

    def execute(self, sql, params=None):
        self.queries.append((str(sql), params))

    def fetchone(self):
        return self._responses.pop(0) if self._responses else None

    def fetchall(self):
        return self._responses.pop(0) if self._responses else []

    def __enter__(self):
        return self

    def __exit__(self, *args):
        return False


class _FakeConn:
    def __init__(self, fail_first_ping: bool = False):
        self.closed = 0
        self.committed = 0
        self.rolled_back = 0
        self.fail_first_ping = fail_first_ping
        self.cursors: list[_FakeCursor] = []

    def cursor(self, cursor_factory=None):
        cur = _FakeCursor()
        if self.fail_first_ping:
            self.fail_first_ping = False
            import psycopg2

            def boom(sql, params=None):
                raise psycopg2.OperationalError("stale neon connection")

            cur.execute = boom
        self.cursors.append(cur)
        return cur

    def commit(self):
        self.committed += 1

    def rollback(self):
        self.rolled_back += 1

    def close(self):
        self.closed = 1


class _FakePool:
    def __init__(self, conns):
        self.conns = list(conns)
        self.returned: list[tuple[_FakeConn, bool]] = []
        self.closed = False
        self.minconn = 2
        self.maxconn = 10
        self._pool = list(conns)
        self._used = {}

    def getconn(self):
        return self.conns.pop(0)

    def putconn(self, conn, close=False):
        self.returned.append((conn, close))

    def closeall(self):
        self.closed = True


def test_sandbox_context_sets_local_search_path(monkeypatch):
    fake_conn = _FakeConn()
    fake_pool = _FakePool([fake_conn])
    monkeypatch.setattr(database, "init_db_pool", lambda **kw: fake_pool)

    tok = database.set_active_schema("sandbox")
    try:
        with database.get_db_cursor() as cur:
            cur.execute("SELECT 1")
    finally:
        database.reset_active_schema(tok)

    assert database.get_active_schema() == "public"
    executed_sql = [q[0] for c in fake_conn.cursors for q in c.queries]
    assert any("SET LOCAL search_path TO sandbox, public" in s for s in executed_sql)
    assert fake_conn.committed == 1


def test_stale_pool_connection_is_evicted_and_replaced(monkeypatch):
    stale = _FakeConn(fail_first_ping=True)
    fresh = _FakeConn()
    fake_pool = _FakePool([stale, fresh])
    monkeypatch.setattr(database, "init_db_pool", lambda **kw: fake_pool)

    with database.get_db_cursor() as cur:
        cur.execute("SELECT 42")

    assert fake_pool.returned == [(stale, True), (fresh, False)]


def test_clinic_store_and_audit_use_postgres_not_memory(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")

    cur = _FakeCursor(
        responses=[
            [{"specialty_id": "spec_internal", "doctor_count": 2}],
            [{"branch_id": "branch_cairo", "name_ar": "القاهرة"}],
            [{"doctor_id": "doc_999", "full_name": "د. اختبار", "rating_avg": 4.9, "languages": ["ar"]}],
            [{"rule_id": "rule_1", "threshold": 90.0}],
            [{"alert_id": "alt_9", "patient_id": "pat_1", "patient_name": "أحمد", "created_at": None, "resolved_at": None}],
            [{"item_id": "revq_9", "review_status": "pending", "created_at": None, "reviewed_at": None}],
            [{"observation_id": "obs_9", "value_num": 6.5, "value_text": None, "ref_min": 4.0, "ref_max": 5.6, "observed_at": None}],
            [{"audit_id": "aud_pg", "actor": "usr_1", "logged_at": None}],
        ]
    )

    @contextmanager
    def fake_cursor():
        yield cur

    monkeypatch.setattr(clinic_store, "get_db_cursor", fake_cursor)
    monkeypatch.setattr(store, "get_db_cursor", fake_cursor)

    assert clinic_store.ClinicRepository.list_specialties()[0]["specialty_id"] == "spec_internal"
    assert clinic_store.ClinicRepository.list_branches()[0]["branch_id"] == "branch_cairo"
    assert clinic_store.ClinicRepository.list_doctors()[0]["doctor_id"] == "doc_999"
    assert clinic_store.ClinicRepository.list_rules()[0]["threshold"] == 90.0
    assert clinic_store.ClinicRepository.list_alerts()[0]["alert_id"] == "alt_9"
    assert clinic_store.ClinicRepository.list_review_queue()[0]["item_id"] == "revq_9"
    assert clinic_store.ClinicRepository.list_observations("pat_1")[0]["value"] == 6.5
    assert store.StoreRepository.list_audit_logs()[0]["audit_id"] == "aud_pg"
    assert len(cur.queries) == 8


def test_list_patient_extractions_and_get_extraction_avoid_n_plus_1(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setenv("DATABASE_URL", "postgresql://user:pass@localhost:5432/db")

    cur = _FakeCursor(
        responses=[
            {
                "result_id": "res_1",
                "document_id": "doc_1",
                "patient_id": "pat_1",
                "test_name": "HbA1c",
                "canonical_test_key": "hba1c",
                "report_date": None,
                "value_text": "6.5",
                "value_number": 6.5,
                "extracted_text": "6.5",
                "extracted_value": 6.5,
                "unit": "%",
                "range_low": 4.0,
                "range_high": 5.6,
                "ref_min": 4.0,
                "ref_max": 5.6,
                "range_text": None,
                "source_page": 1,
                "source_excerpt": "HbA1c 6.5 %",
                "confidence": 0.95,
                "is_uncertain": False,
                "observed_at": None,
                "model": "m",
                "prompt_version": "p",
                "rv_status": None,
            },
            [],
        ]
    )

    @contextmanager
    def fake_cursor():
        yield cur

    monkeypatch.setattr(lab_repo, "get_db_cursor", fake_cursor)
    one = lab_repo.get_extraction("res_1")
    many = lab_repo.list_patient_extractions("pat_1")
    assert one is not None and one["result_id"] == "res_1"
    assert many == []
    # Exactly 1 SQL query for get_extraction + 1 SQL query for list_patient_extractions
    assert len(cur.queries) == 2


def test_demo_seeder_refuses_production_public_schema(monkeypatch):
    monkeypatch.setenv("MEDASSIST_ENV", "production")
    with pytest.raises(RuntimeError, match="production public schema"):
        demo_seed.seed_demo_data("public")


def test_alembic_offline_sql_generates_public_and_sandbox_without_demo_inserts():
    gateway_dir = os.path.dirname(os.path.dirname(__file__))
    env = {
        **os.environ,
        "DATABASE_URL": "postgresql://medassist:medassist@localhost:5432/medassist",
    }
    proc = subprocess.run(
        [sys.executable, "-m", "alembic", "upgrade", "head", "--sql"],
        cwd=gateway_dir,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    sql = proc.stdout
    assert "SET search_path TO public, public" in sql
    assert "SET search_path TO sandbox, public" in sql
    assert "CREATE TABLE IF NOT EXISTS review_queue" in sql
    assert "CREATE TABLE IF NOT EXISTS refresh_tokens" in sql
    assert "trg_audit_log_append_only" in sql
    assert "Clinic@2026" not in sql
    assert "patient1@synthetic.local" not in sql
