"""Alembic environment supporting public and sandbox PostgreSQL schemas."""
from __future__ import annotations

from logging.config import fileConfig
import os
import sys

from alembic import context
from sqlalchemy import create_engine, pool, text

_GATEWAY_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if _GATEWAY_DIR not in sys.path:
    sys.path.insert(0, _GATEWAY_DIR)

try:
    from dotenv import load_dotenv

    load_dotenv(os.path.join(os.path.dirname(_GATEWAY_DIR), ".env"), override=False)
except ImportError:
    pass

from core.settings import load_settings  # noqa: E402

config = context.config
if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = None


def _database_url() -> str:
    direct = (os.getenv("DATABASE_URL_DIRECT") or "").strip()
    url = direct or load_settings().database_url or "postgresql://medassist:medassist_local@localhost:5432/medassist"
    if url.startswith("postgres://"):
        url = "postgresql://" + url[len("postgres://") :]
    return url


def _requested_schemas() -> list[str]:
    x_args = context.get_x_argument(as_dictionary=True)
    raw = (x_args.get("schema") or "public,sandbox").strip()
    schemas = [s.strip() for s in raw.split(",") if s.strip() in ("public", "sandbox")]
    return schemas or ["public"]


def run_migrations_offline() -> None:
    url = _database_url()
    for schema in _requested_schemas():
        context.configure(
            url=url,
            target_metadata=target_metadata,
            literal_binds=True,
            dialect_opts={"paramstyle": "named"},
            version_table_schema=schema,
        )
        with context.begin_transaction():
            context.execute(text(f"SET search_path TO {schema}, public"))
            context.run_migrations()


def run_migrations_online() -> None:
    engine = create_engine(_database_url(), poolclass=pool.NullPool)
    schemas = _requested_schemas()

    with engine.connect() as connection:
        for schema in schemas:
            if schema != "public":
                connection.execute(text(f"CREATE SCHEMA IF NOT EXISTS {schema}"))
            connection.execute(text(f"SET search_path TO {schema}, public"))
            connection.commit()

            context.configure(
                connection=connection,
                target_metadata=target_metadata,
                version_table_schema=schema,
            )
            with context.begin_transaction():
                connection.execute(text(f"SET LOCAL search_path TO {schema}, public"))
                context.run_migrations()


if context.is_offline_mode():
    run_migrations_offline()
else:
    run_migrations_online()
