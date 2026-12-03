"""Apply database migrations in db/migrations/ in order.

    python scripts/migrate.py                 # uses DATABASE_URL from .env
    python scripts/migrate.py --database-url postgresql://...   # another database

Each file runs once. Applied files are recorded in the table schema_migrations.
"""
from __future__ import annotations

import argparse
import sys

import _bootstrap  # noqa: F401

import psycopg

from app.config import settings

MIGRATIONS_DIR = _bootstrap.ROOT / "db" / "migrations"


def render(sql: str) -> str:
    dim = int(settings.EMBEDDING_DIM)
    sql = sql.replace("{{EMBEDDING_DIM}}", str(dim))
    if dim > 2000:  # HNSW limit
        lines = [ln for ln in sql.splitlines() if "USING hnsw" not in ln and "idx_chunks_embedding_hnsw" not in ln]
        sql = "\n".join(lines)
    return sql


def run(database_url: str | None = None, quiet: bool = False) -> list[str]:
    url = database_url or settings.DATABASE_URL
    say = (lambda *a: None) if quiet else print
    try:
        conn = psycopg.connect(url, autocommit=True, connect_timeout=10)
    except psycopg.OperationalError as exc:
        print("[FAIL] Cannot connect to PostgreSQL.")
        print("       Check DATABASE_URL in .env and that the database server is running.")
        print(f"       Details: {str(exc).strip().splitlines()[0]}")
        sys.exit(1)

    applied_now: list[str] = []
    with conn:
        conn.execute("""CREATE TABLE IF NOT EXISTS schema_migrations (
                          version text PRIMARY KEY, applied_at timestamptz NOT NULL DEFAULT now())""")
        done = {r[0] for r in conn.execute("SELECT version FROM schema_migrations").fetchall()}
        files = sorted(MIGRATIONS_DIR.glob("*.sql"))
        for f in files:
            if f.name in done:
                say(f"  skip   {f.name} (already applied)")
                continue
            say(f"  apply  {f.name} ...")
            sql = render(f.read_text(encoding="utf-8"))
            try:
                with conn.transaction():
                    conn.execute(sql)
                    conn.execute("INSERT INTO schema_migrations (version) VALUES (%s)", (f.name,))
            except psycopg.errors.FeatureNotSupported as exc:
                print(f"[FAIL] {f.name}: {exc}")
                sys.exit(1)
            except psycopg.Error as exc:
                msg = str(exc).strip().splitlines()[0]
                print(f"[FAIL] {f.name}: {msg}")
                if "vector" in msg and ("extension" in msg or "control file" in msg):
                    print("       pgvector is not installed on this PostgreSQL server.")
                    print("       Use the Docker image pgvector/pgvector:pg16 (docker-compose.yml) or a")
                    print("       hosted Postgres that supports pgvector (e.g. Neon). See README.")
                elif "already exists" in msg:
                    print("       The database already has tables that were not created by this tool.")
                    print("       For a clean start run:  python scripts/reset_db.py --yes")
                sys.exit(1)
            applied_now.append(f.name)
    conn.close()
    say(f"[OK] Migrations complete ({len(applied_now)} applied now). Vector size = {settings.EMBEDDING_DIM}.")
    return applied_now


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--database-url", default=None)
    args = p.parse_args()
    run(args.database_url)
