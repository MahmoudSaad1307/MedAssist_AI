"""DANGER: delete every table in the database and start empty.

    python scripts/reset_db.py --yes

Use this only on your local development database (synthetic data).
Afterwards run:  python scripts/migrate.py   then   python scripts/seed.py
"""
from __future__ import annotations

import argparse
import sys

import _bootstrap  # noqa: F401

import psycopg

from app.config import settings


def reset(database_url: str) -> None:
    with psycopg.connect(database_url, autocommit=True, connect_timeout=10) as conn:
        conn.execute("DROP SCHEMA IF EXISTS public CASCADE")
        conn.execute("CREATE SCHEMA public")
        conn.execute("GRANT ALL ON SCHEMA public TO public")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--yes", action="store_true", help="confirm you really want to delete everything")
    p.add_argument("--database-url", default=None)
    args = p.parse_args()
    if not args.yes:
        print("Refusing to run without --yes. This deletes ALL tables and data.")
        sys.exit(2)
    url = args.database_url or settings.DATABASE_URL
    try:
        reset(url)
    except psycopg.OperationalError as exc:
        print(f"[FAIL] Cannot connect: {str(exc).strip().splitlines()[0]}")
        sys.exit(1)
    print("[OK] Database emptied. Next: python scripts/migrate.py  and  python scripts/seed.py")
