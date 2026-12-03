"""Small helpers around a PostgreSQL connection pool. Every row comes back as a dict."""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path
from urllib.parse import urlparse

import psycopg
from psycopg import Connection, sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"
MIGRATIONS_DIR = SQL_DIR / "migrations"
MIGRATIONS_LOCK = 401_100  # any fixed number: only one start-up applies table changes at a time

log = logging.getLogger(__name__)


def schema_options(schema: str) -> dict:
    """With a schema, every connection works only inside it, so a name like appointments is always the service's."""
    return {"options": f"-c search_path={schema}"} if schema else {}


pool = ConnectionPool(
    settings.database_url,
    kwargs={"row_factory": dict_row, "autocommit": True, **schema_options(settings.database_schema)},
    open=False,
)


def check_database_url(database_url: str, schema: str) -> None:
    """Stop at start-up, with a clear reason, when DATABASE_SCHEMA can't work with this address.

    The schema is set when each connection opens (search_path). Neon's pooled address (a host with "-pooler") goes
    through PgBouncer, which refuses that setting, so the service needs Neon's direct address.
    """
    host = urlparse(database_url).hostname or ""
    if schema and "-pooler" in host:
        raise RuntimeError(
            "DATABASE_SCHEMA needs a direct database address: Neon's pooled one (-pooler) refuses the schema "
            "setting. Use the connection string without -pooler."
        )


def check_team_schema(database_schema: str, team_schema: str) -> None:
    """Refuse a shared-database start-up without TEAM_SCHEMA, so signed-up patients never silently 404."""
    if database_schema and not team_schema:
        raise RuntimeError(
            "DATABASE_SCHEMA is set without TEAM_SCHEMA: when sharing the team's database (for example "
            "DATABASE_SCHEMA=mazen), set TEAM_SCHEMA=public so signed-up patients and clinic doctors are visible."
        )


def verify_schema(schema: str) -> None:
    """With DATABASE_SCHEMA, make sure the connections really work in it, or a table name could reach the team's."""
    if not schema:
        return
    current = query_one("SELECT current_schema() AS name")
    if current is None or current["name"] != schema:
        raise RuntimeError(
            f"Connections work in schema {current and current['name']!r}, not {schema!r}: the database address "
            "must accept the search_path setting (Neon: the direct address, without -pooler)."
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


def migrate(database_url: str, schema: str = "", migrations_dir: Path = MIGRATIONS_DIR) -> list[str]:
    """Apply the table changes in sql/migrations/ that this database hasn't had yet, in order of their numbers.

    sql/01_schema.sql is the starting point; every later change is a new numbered file there, never an edit of one
    already applied. Each file runs in one transaction together with its line in schema_migrations, so it is applied
    exactly once, completely or not at all, and a failing one stops the start-up. Returns the files applied.
    """
    applied: list[str] = []
    with psycopg.connect(database_url, autocommit=True, **schema_options(schema)) as conn:
        conn.execute("SELECT pg_advisory_lock(%s)", [MIGRATIONS_LOCK])
        try:
            conn.execute(
                """CREATE TABLE IF NOT EXISTS schema_migrations (
                       version    TEXT PRIMARY KEY,
                       applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
                   )"""
            )
            done = {row[0] for row in conn.execute("SELECT version FROM schema_migrations")}
            for sql_file in sorted(migrations_dir.glob("*.sql")):
                if sql_file.name in done:
                    continue
                with conn.transaction():
                    conn.execute(sql_file.read_text())
                    conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", [sql_file.name])
                applied.append(sql_file.name)
                log.info("Applied table change %s", sql_file.name)
        finally:
            conn.execute("SELECT pg_advisory_unlock(%s)", [MIGRATIONS_LOCK])
    return applied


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
