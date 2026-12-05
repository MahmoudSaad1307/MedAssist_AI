"""Runtime feature flags store backed by Postgres app_flags table with memory fallback."""
from __future__ import annotations

import copy
import json
from typing import Any, Dict

from database import get_db_cursor
from repositories.store import _use_postgres

DEFAULT_FLAGS: Dict[str, Any] = {
    "tts_enabled": True,
    "uploads_enabled": True,
    "maintenance_banner": "",
    "ai_provider": "auto",
}

_FLAGS_MEM: Dict[str, Any] = copy.deepcopy(DEFAULT_FLAGS)


def reset_runtime_flags() -> None:
    _FLAGS_MEM.clear()
    _FLAGS_MEM.update(copy.deepcopy(DEFAULT_FLAGS))


def get_runtime_flags() -> Dict[str, Any]:
    flags = copy.deepcopy(DEFAULT_FLAGS)
    flags.update(_FLAGS_MEM)
    if _use_postgres():
        try:
            with get_db_cursor() as cur:
                cur.execute("SELECT key, value_json FROM app_flags")
                for row in cur.fetchall():
                    val = row["value_json"]
                    if isinstance(val, dict) and "value" in val:
                        flags[row["key"]] = val["value"]
                    else:
                        flags[row["key"]] = val
        except Exception:
            pass
    return flags


def set_runtime_flags(updates: Dict[str, Any], actor: str) -> Dict[str, Any]:
    current = get_runtime_flags()
    for key, val in updates.items():
        if val is not None and key in DEFAULT_FLAGS:
            current[key] = val
            _FLAGS_MEM[key] = val
    if _use_postgres():
        try:
            with get_db_cursor() as cur:
                for key, val in current.items():
                    cur.execute(
                        """
                        INSERT INTO app_flags (key, value_json, updated_by, updated_at)
                        VALUES (%s, %s::jsonb, %s, NOW())
                        ON CONFLICT (key) DO UPDATE
                        SET value_json = EXCLUDED.value_json,
                            updated_by = EXCLUDED.updated_by,
                            updated_at = NOW()
                        """,
                        (key, json.dumps({"value": val}), actor),
                    )
        except Exception:
            pass
    return current
