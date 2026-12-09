"""Startup database migration helper using Alembic cleanly."""
from __future__ import annotations

import logging
import os

from core.settings import load_settings
from database import get_db_cursor

logger = logging.getLogger("medassist.migrate")


def _needs_upgrade(expected_head: str) -> bool:
    with get_db_cursor() as cur:
        cur.execute(
            """
            SELECT
                to_regclass('public.refresh_tokens') AS rt,
                to_regclass('public.password_reset_tokens') AS prt,
                to_regclass('public.app_flags') AS flags,
                to_regclass('sandbox.app_flags') AS sb_flags,
                to_regclass('public.alembic_version') AS av
            """
        )
        row = cur.fetchone() or {}
        if not (row.get("rt") and row.get("prt") and row.get("flags") and row.get("sb_flags") and row.get("av")):
            return True
        cur.execute("SELECT version_num FROM public.alembic_version LIMIT 1")
        ver_row = cur.fetchone() or {}
        return ver_row.get("version_num") != expected_head


def ensure_database_migrated() -> bool:
    """Run Alembic upgrade for public and sandbox schemas if required tables/versions are missing.

    Returns True if migrations ran or were already up to date, False if skipped (memory mode).
    """
    settings = load_settings()
    if not settings.database_url or settings.storage_mode == "memory":
        return False

    from alembic import command
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    gateway_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    alembic_ini = os.path.join(gateway_dir, "alembic.ini")
    cfg = Config(alembic_ini)
    cfg.set_main_option("script_location", os.path.join(gateway_dir, "migrations"))
    expected_head = ScriptDirectory.from_config(cfg).get_current_head() or ""

    try:
        if expected_head and not _needs_upgrade(expected_head):
            return True
    except Exception as exc:
        logger.warning("Pre-migration schema probe failed (%s); attempting full upgrade", exc.__class__.__name__)

    command.upgrade(cfg, "head")
    logger.info("Alembic schemas (public, sandbox) upgraded cleanly to head (%s)", expected_head)
    return True
