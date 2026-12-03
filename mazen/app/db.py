"""Small helpers around a PostgreSQL connection pool. Every row comes back as a dict."""

from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

import psycopg
from psycopg import Connection, sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"


def schema_options(schema: str) -> dict:
    """With a schema, every connection works only inside it, so a name like appointments is always the service's."""
    return {"options": f"-c search_path={schema}"} if schema else {}


pool = ConnectionPool(
    settings.database_url,
    kwargs={"row_factory": dict_row, "autocommit": True, **schema_options(settings.database_schema)},
    open=False,
)


def ensure_schema(database_url: str, schema: str) -> bool:
    """In a shared database: create the schema and load sql/ (tables and demo data) into it, the first time only.

    Returns whether it loaded them. All or nothing: a failure leaves no half-made schema behind. Without a schema
    there is nothing to do, because the database is the service's own.
    """
    if not schema:
        return False
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(sql.Identifier(schema)))
        conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(schema)))
        if conn.execute("SELECT to_regclass('reminders') IS NOT NULL").fetchone()[0]:
            return False
        with conn.transaction():
            for sql_file in sorted(SQL_DIR.glob("*.sql")):
                conn.execute(sql_file.read_text())
    return True


def open_pool() -> None:
    pool.open(wait=True)


def close_pool() -> None:
    pool.close()


def query(sql: str, params=None) -> list[dict]:
    """Run a SELECT (or an UPDATE ... RETURNING) and return all rows."""
    with pool.connection() as conn:
        return conn.execute(sql, params).fetchall()


def query_one(sql: str, params=None) -> dict | None:
    """Return the first row, or None when there is none."""
    rows = query(sql, params)
    return rows[0] if rows else None


def execute(sql: str, params=None) -> int:
    """Run an INSERT, UPDATE or DELETE and return how many rows it changed."""
    with pool.connection() as conn:
        return conn.execute(sql, params).rowcount


@contextmanager
def transaction() -> Iterator[Connection]:
    """Everything done with the yielded connection is saved together, or not at all."""
    with pool.connection() as conn:
        with conn.transaction():
            yield conn
