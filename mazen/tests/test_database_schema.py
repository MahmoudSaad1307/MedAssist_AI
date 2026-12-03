"""A shared database (the team's): the service keeps its tables in its own Postgres schema (DATABASE_SCHEMA)."""

import os

import psycopg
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
