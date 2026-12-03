"""A shared database (the team's): the service keeps its tables in its own Postgres schema (DATABASE_SCHEMA)."""

import os

import psycopg
import pytest
from psycopg import sql

from app import db

SCHEMA = "mazen_schema_test"


def drop_schema(database_url: str) -> None:
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(SCHEMA)))


def test_a_shared_database_gets_the_tables_and_demo_data_in_their_own_schema(client):
    database_url = os.environ["DATABASE_URL"]  # the test database
    drop_schema(database_url)
    try:
        assert db.ensure_schema(database_url, SCHEMA) is True
        assert db.ensure_schema(database_url, SCHEMA) is False  # only the first time

        with psycopg.connect(database_url, autocommit=True, **db.schema_options(SCHEMA)) as conn:
            tables = {
                row[0]
                for row in conn.execute(
                    "SELECT table_name FROM information_schema.tables WHERE table_schema = %s", [SCHEMA]
                )
            }
            assert {"appointments", "doctors", "doctor_slots", "reminders", "followups", "patients"} <= tables
            # Unqualified names mean the schema's tables: the demo patients are there.
            assert conn.execute("SELECT count(*) FROM patients").fetchone()[0] == 3
    finally:
        drop_schema(database_url)


def test_without_a_schema_the_database_is_left_alone():
    assert db.ensure_schema(os.environ["DATABASE_URL"], "") is False
    assert db.schema_options("") == {}


# ---------- Table changes (sql/migrations/) ----------


def test_table_changes_are_applied_once_in_order_and_all_or_nothing(client, tmp_path):
    database_url = os.environ["DATABASE_URL"]
    drop_schema(database_url)
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(SCHEMA)))
    try:
        (tmp_path / "001_create_probe.sql").write_text("CREATE TABLE probe (id int);")
        (tmp_path / "002_add_note.sql").write_text("ALTER TABLE probe ADD COLUMN note text;")
        assert db.migrate(database_url, SCHEMA, tmp_path) == ["001_create_probe.sql", "002_add_note.sql"]
        assert db.migrate(database_url, SCHEMA, tmp_path) == []  # nothing new: nothing runs twice

        # A failing change stops the start-up and leaves the database as it was.
        (tmp_path / "003_add_extra.sql").write_text(
            "ALTER TABLE probe ADD COLUMN extra int; SELECT * FROM no_such_table;"
        )
        with pytest.raises(psycopg.errors.UndefinedTable):
            db.migrate(database_url, SCHEMA, tmp_path)
        with psycopg.connect(database_url, autocommit=True, **db.schema_options(SCHEMA)) as conn:
            columns = {
                row[0]
                for row in conn.execute(
                    """SELECT column_name FROM information_schema.columns
                       WHERE table_schema = %s AND table_name = 'probe'""",
                    [SCHEMA],
                )
            }
            assert columns == {"id", "note"}
            versions = [row[0] for row in conn.execute("SELECT version FROM schema_migrations ORDER BY version")]
            assert versions == ["001_create_probe.sql", "002_add_note.sql"]

        # Once corrected, it applies.
        (tmp_path / "003_add_extra.sql").write_text("ALTER TABLE probe ADD COLUMN extra int;")
        assert db.migrate(database_url, SCHEMA, tmp_path) == ["003_add_extra.sql"]
    finally:
        drop_schema(database_url)


def test_the_service_applies_its_table_changes_when_it_starts(client):
    with psycopg.connect(os.environ["DATABASE_URL"]) as conn:
        assert conn.execute("SELECT to_regclass('schema_migrations') IS NOT NULL").fetchone()[0]


# ---------- The database address ----------


def test_neons_pooled_address_is_refused_with_a_clear_reason():
    pooled = "postgresql://user:secret@ep-quiet-sky-123456-pooler.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    direct = "postgresql://user:secret@ep-quiet-sky-123456.eu-central-1.aws.neon.tech/neondb?sslmode=require"
    with pytest.raises(RuntimeError, match="without -pooler"):
        db.check_database_url(pooled, "mazen")
    db.check_database_url(direct, "mazen")  # the direct address is fine
    db.check_database_url(pooled, "")  # and without a schema the pooled one is too


def test_shared_schema_requires_team_schema():
    with pytest.raises(RuntimeError, match="TEAM_SCHEMA"):
        db.check_team_schema("mazen", "")
    db.check_team_schema("mazen", "public")
    db.check_team_schema("", "")


def test_connections_must_really_work_in_the_schema(client):
    db.verify_schema("")  # nothing to check
    db.verify_schema("public")  # the test database's connections work in public
    with pytest.raises(RuntimeError, match="not 'mazen'"):
        db.verify_schema("mazen")
