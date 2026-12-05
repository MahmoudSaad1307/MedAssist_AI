"""PostgreSQL connection pooling and request-scoped schema (public vs sandbox) support."""
from __future__ import annotations

from contextlib import contextmanager
import contextvars
import os
import threading
from typing import Optional

import psycopg2
from psycopg2.extras import RealDictCursor
from psycopg2.pool import ThreadedConnectionPool

from core.settings import load_settings

DATABASE_URL = os.getenv(
    "DATABASE_URL",
    "postgresql://medassist:medassist_local@localhost:5432/medassist",
)

_ACTIVE_SCHEMA: contextvars.ContextVar[str] = contextvars.ContextVar("medassist_db_schema", default="public")
_POOL_LOCK = threading.Lock()
_POOL: Optional[ThreadedConnectionPool] = None
_POOL_DSN: Optional[str] = None


def get_active_schema() -> str:
    schema = _ACTIVE_SCHEMA.get()
    return schema if schema in ("public", "sandbox") else "public"


def set_active_schema(schema: str) -> contextvars.Token[str]:
    target = "sandbox" if schema == "sandbox" else "public"
    return _ACTIVE_SCHEMA.set(target)


def reset_active_schema(token: contextvars.Token[str]) -> None:
    _ACTIVE_SCHEMA.reset(token)


def _current_dsn() -> str:
    return load_settings().database_url or DATABASE_URL


def init_db_pool(minconn: int = 2, maxconn: int = 10) -> Optional[ThreadedConnectionPool]:
    global _POOL, _POOL_DSN
    dsn = _current_dsn()
    if not dsn:
        return None
    with _POOL_LOCK:
        if _POOL is not None and _POOL_DSN == dsn and not _POOL.closed:
            return _POOL
        if _POOL is not None and not _POOL.closed:
            _POOL.closeall()
        _POOL = ThreadedConnectionPool(minconn=minconn, maxconn=maxconn, dsn=dsn)
        _POOL_DSN = dsn
        return _POOL


def close_db_pool() -> None:
    global _POOL, _POOL_DSN
    with _POOL_LOCK:
        if _POOL is not None and not _POOL.closed:
            _POOL.closeall()
        _POOL = None
        _POOL_DSN = None


def get_pool_stats() -> dict:
    pool = _POOL
    if pool is None or pool.closed:
        return {"initialized": False, "minconn": 0, "maxconn": 0, "idle": 0, "in_use": 0}
    return {
        "initialized": True,
        "minconn": pool.minconn,
        "maxconn": pool.maxconn,
        "idle": len(getattr(pool, "_pool", [])),
        "in_use": len(getattr(pool, "_used", {})),
    }


def _acquire_connection():
    dsn = _current_dsn()
    pool = init_db_pool()
    if pool is None:
        return psycopg2.connect(dsn), None
    conn = pool.getconn()
    if conn.closed:
        pool.putconn(conn, close=True)
        conn = pool.getconn()
    try:
        # Lightweight ping so idle-dropped Neon connections reconnect cleanly
        with conn.cursor() as ping_cur:
            ping_cur.execute("SELECT 1")
        conn.rollback()
    except (psycopg2.OperationalError, psycopg2.InterfaceError):
        pool.putconn(conn, close=True)
        conn = pool.getconn()
    return conn, pool


@contextmanager
def get_db_cursor():
    conn, pool = _acquire_connection()
    schema = get_active_schema()
    close_on_return = False
    try:
        with conn.cursor(cursor_factory=RealDictCursor) as cur:
            if schema == "sandbox":
                cur.execute("SET LOCAL search_path TO sandbox, public")
            yield cur
            conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            close_on_return = True
        raise
    finally:
        if pool is not None:
            pool.putconn(conn, close=close_on_return or bool(conn.closed))
        else:
            conn.close()
