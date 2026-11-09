"""Small helpers around a PostgreSQL connection pool. Every row comes back as a dict."""

from collections.abc import Iterator
from contextlib import contextmanager

from psycopg import Connection
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from app.config import settings

pool = ConnectionPool(
    settings.database_url,
    kwargs={"row_factory": dict_row, "autocommit": True},
    open=False,
)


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
