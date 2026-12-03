"""Load the demo data.

    python scripts/seed.py

1. db/seed/03_seed_demo.sql   - the team's shared demo data (only if the DB is still empty)
2. embeds any knowledge chunk that has no vector yet (needs EMBEDDING_API_KEY)
"""
from __future__ import annotations

import argparse
import sys

import _bootstrap  # noqa: F401

import psycopg

from app.config import settings

SEED_DIR = _bootstrap.ROOT / "db" / "seed"


def run(database_url: str | None = None, embed: bool = True, quiet: bool = False) -> None:
    url = database_url or settings.DATABASE_URL
    say = (lambda *a: None) if quiet else print
    try:
        conn = psycopg.connect(url, autocommit=True, connect_timeout=10)
    except psycopg.OperationalError as exc:
        print(f"[FAIL] Cannot connect to PostgreSQL: {str(exc).strip().splitlines()[0]}")
        sys.exit(1)
    with conn:
        try:
            seeded = conn.execute("SELECT 1 FROM patients WHERE patient_id = 'pat_001'").fetchone()
        except psycopg.errors.UndefinedTable:
            print("[FAIL] Tables do not exist yet. Run:  python scripts/migrate.py")
            sys.exit(1)
        if seeded:
            say("  skip   03_seed_demo.sql (demo data already loaded)")
        else:
            say("  load   03_seed_demo.sql ...")
            with conn.transaction():
                conn.execute((SEED_DIR / "03_seed_demo.sql").read_text(encoding="utf-8"))
    conn.close()

    if not embed:
        return
    if not settings.embeddings_configured:
        say("[WARN] EMBEDDING_API_KEY is empty: the demo chunk was not embedded. Set the key and run this again.")
        return
    from app import db
    from app.errors import ApiError
    from app.services.knowledge import embed_missing_chunks
    db.init_pool(url)
    try:
        n = embed_missing_chunks()
        say(f"  embed  {n} chunk(s) embedded")
    except ApiError as exc:
        say(f"[WARN] Could not embed chunks: {exc.message}. Check EMBEDDING_* in .env, then run seed again.")
    finally:
        db.close_pool()
    say("[OK] Seed complete.")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--database-url", default=None)
    p.add_argument("--no-embed", action="store_true")
    args = p.parse_args()
    run(args.database_url, embed=not args.no_embed)
