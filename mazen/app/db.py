"""Small helpers around a PostgreSQL connection pool. Works with Neon pooler and direct URLs."""

import logging
from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from pathlib import Path
from urllib.parse import urlparse

import psycopg
from psycopg import Connection, sql
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

SQL_DIR = Path(__file__).resolve().parent.parent / "sql"
MIGRATIONS_DIR = SQL_DIR / "migrations"
MIGRATIONS_LOCK = 401_100  # advisory lock key so only one startup runs DDL migrations at a time

log = logging.getLogger(__name__)

_ACTIVE_SCHEMA_OVERRIDE: ContextVar[str | None] = ContextVar("mazen_active_schema", default=None)


def set_active_schema(schema: str | None) -> None:
    """Override active Postgres schema for the current request (e.g. 'sandbox')."""
    if schema and not schema.replace("_", "").isalnum():
        raise ValueError(f"Invalid schema name: {schema!r}")
    _ACTIVE_SCHEMA_OVERRIDE.set(schema)


def get_active_schema() -> str:
    override = _ACTIVE_SCHEMA_OVERRIDE.get()
    if override:
        return override
    return settings.database_schema or "public"


def schema_options(schema: str) -> dict:
    """Return optional search_path connection kwargs ONLY for non-pooler hosts (compatibility helper)."""
    return {"options": f"-c search_path={schema}"} if schema else {}


def _set_search_path(conn: Connection, schema: str) -> None:
    if schema and schema != "public":
        conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
    elif settings.database_schema:
        conn.execute(
            sql.SQL("SET search_path TO {}, public").format(sql.Identifier(settings.database_schema))
        )


def _configure_pool_connection(conn: Connection) -> None:
    """Initialize each new pool connection with search_path over SQL (works cleanly with Neon -pooler)."""
    if settings.database_schema:
        conn.execute(
            sql.SQL("SET search_path TO {}, public").format(sql.Identifier(settings.database_schema))
        )


pool = ConnectionPool(
    settings.database_url,
    kwargs={"row_factory": dict_row, "autocommit": True},
    configure=_configure_pool_connection,
    open=False,
)


def check_database_url(database_url: str, schema: str) -> None:
    """Validate database URL scheme; both Neon -pooler and direct URLs are supported."""
    parsed = urlparse(database_url)
    if parsed.scheme not in ("postgres", "postgresql", "postgresql+psycopg", "postgresql+psycopg2"):
        raise RuntimeError("DATABASE_URL must be a valid PostgreSQL connection string")


def check_team_schema(database_schema: str, team_schema: str) -> None:
    """Refuse a shared-database start-up without TEAM_SCHEMA, so signed-up patients never silently 404."""
    if database_schema and not team_schema:
        raise RuntimeError(
            "DATABASE_SCHEMA is set without TEAM_SCHEMA: when sharing the team's database (for example "
            "DATABASE_SCHEMA=mazen), set TEAM_SCHEMA=public so signed-up patients and clinic doctors are visible."
        )


def verify_schema(schema: str) -> None:
    """Verify connections resolve inside the configured schema."""
    if not schema:
        return
    with pool.connection() as conn:
        _set_search_path(conn, schema)
        current = conn.execute("SELECT current_schema() AS name").fetchone()
    if current is None or current["name"] != schema:
        raise RuntimeError(
            f"Connections work in schema {current and current['name']!r}, not {schema!r}."
        )


def ensure_schema(database_url: str, schema: str, seed_demo: bool | None = None) -> bool:
    """In a shared database: create schema and load sql/ tables the first time only.

    Demo patients/medications (02_seed.sql) are loaded ONLY when `seed_demo` is True (default: not production).
    """
    if not schema:
        return False
    if seed_demo is None:
        seed_demo = not settings.is_production

    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("CREATE SCHEMA IF NOT EXISTS {}").format(sql.Identifier(schema)))
        conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
        if conn.execute("SELECT to_regclass('reminders') IS NOT NULL").fetchone()[0]:
            return False
        with conn.transaction():
            for sql_file in sorted(SQL_DIR.glob("*.sql")):
                if sql_file.name == "02_seed.sql" and not seed_demo:
                    log.info("Skipping synthetic 02_seed.sql in production mode")
                    continue
                conn.execute(sql_file.read_text())
    return True


def migrate(database_url: str, schema: str = "", migrations_dir: Path = MIGRATIONS_DIR) -> list[str]:
    """Apply numbered SQL files in sql/migrations/ in order, exactly once."""
    applied: list[str] = []
    with psycopg.connect(database_url, autocommit=True) as conn:
        if schema:
            conn.execute(sql.SQL("SET search_path TO {}, public").format(sql.Identifier(schema)))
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


def _prepare_conn_for_override(conn: Connection) -> str | None:
    override = _ACTIVE_SCHEMA_OVERRIDE.get()
    if override:
        conn.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(override)))
    return override


def query(sql_stmt: str, params=None) -> list[dict]:
    """Run a SELECT (or UPDATE ... RETURNING) and return all rows."""
    override = _ACTIVE_SCHEMA_OVERRIDE.get()
    with pool.connection() as conn:
        if override:
            with conn.transaction():
                conn.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(override)))
                return conn.execute(sql_stmt, params).fetchall()
        return conn.execute(sql_stmt, params).fetchall()


def query_one(sql_stmt: str, params=None) -> dict | None:
    """Return the first row, or None when there is none."""
    rows = query(sql_stmt, params)
    return rows[0] if rows else None


def execute(sql_stmt: str, params=None) -> int:
    """Run an INSERT, UPDATE or DELETE and return how many rows it changed."""
    override = _ACTIVE_SCHEMA_OVERRIDE.get()
    with pool.connection() as conn:
        if override:
            with conn.transaction():
                conn.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(override)))
                return conn.execute(sql_stmt, params).rowcount
        return conn.execute(sql_stmt, params).rowcount


@contextmanager
def transaction() -> Iterator[Connection]:
    """Everything done with the yielded connection is saved together, or not at all."""
    override = _ACTIVE_SCHEMA_OVERRIDE.get()
    with pool.connection() as conn:
        with conn.transaction():
            if override:
                conn.execute(sql.SQL("SET LOCAL search_path TO {}, public").format(sql.Identifier(override)))
            yield conn
