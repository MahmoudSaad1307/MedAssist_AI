"""PostgreSQL access (psycopg 3 + a connection pool).

Usage inside a service:

    with db.transaction() as cur:
        cur.execute("SELECT ... WHERE id = %s", (some_id,))
        row = cur.fetchone()          # a dict, thanks to dict_row

The block commits when it ends normally and rolls back on any exception.
"""
from __future__ import annotations

import logging
from contextlib import contextmanager
from typing import Iterator

import psycopg
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool, PoolTimeout

from app.config import settings
from app.errors import ApiError

log = logging.getLogger("medassist.db")

_pool: ConnectionPool | None = None


def _configure(conn: psycopg.Connection) -> None:
    # Every session uses Egypt time, as 01_schema.sql asks.
    conn.execute(f"SET TIME ZONE '{settings.APP_TIMEZONE}'")
    conn.commit()


def init_pool(database_url: str | None = None) -> ConnectionPool:
    global _pool
    if _pool is not None:
        return _pool
    url = database_url or settings.DATABASE_URL
    _pool = ConnectionPool(
        conninfo=url,
        min_size=settings.DB_POOL_MIN,
        max_size=settings.DB_POOL_MAX,
        kwargs={"row_factory": dict_row},
        configure=_configure,
        open=True,
        name="medassist",
        timeout=15,
    )
    return _pool


def close_pool() -> None:
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None


def get_pool() -> ConnectionPool:
    return _pool or init_pool()


@contextmanager
def connection() -> Iterator[psycopg.Connection]:
    try:
        with get_pool().connection() as conn:
            yield conn
    except PoolTimeout:
        log.error("Database is unreachable (pool timeout). Is PostgreSQL running and DATABASE_URL correct?")
        raise ApiError(500, "INTERNAL_ERROR", "Database is unavailable")
    except psycopg.OperationalError as exc:
        log.error("Database connection problem: %s", exc.__class__.__name__)
        raise ApiError(500, "INTERNAL_ERROR", "Database is unavailable")


@contextmanager
def transaction() -> Iterator[psycopg.Cursor]:
    with connection() as conn:
        with conn.cursor() as cur:
            yield cur
        # leaving the pool's connection() block commits (or rolls back on error)


def fetch_one(sql: str, params: tuple | dict | None = None) -> dict | None:
    with transaction() as cur:
        cur.execute(sql, params)
        return cur.fetchone()


def fetch_all(sql: str, params: tuple | dict | None = None) -> list[dict]:
    with transaction() as cur:
        cur.execute(sql, params)
        return cur.fetchall()


def vector_literal(vec: list[float]) -> str:
    """pgvector text format: '[0.1,0.2,...]'. Avoids needing an extra adapter."""
    return "[" + ",".join(f"{float(x):.7f}" for x in vec) + "]"


def ping() -> dict:
    """Used by /health. Never raises."""
    try:
        with connection() as conn:
            row = conn.execute("SELECT extname FROM pg_extension WHERE extname = 'vector'").fetchone()
            conn.execute("SELECT 1 FROM patients LIMIT 1")
            return {"database": "ok", "pgvector": bool(row)}
    except ApiError:
        return {"database": "unreachable", "pgvector": False}
    except psycopg.errors.UndefinedTable:
        return {"database": "connected, but tables missing (run scripts/migrate.py)", "pgvector": False}
    except Exception as exc:  # pragma: no cover - defensive
        return {"database": f"error: {exc.__class__.__name__}", "pgvector": False}
