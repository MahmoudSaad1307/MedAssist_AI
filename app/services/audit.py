"""Audit logging (Karim, contract 5.5). Ids only - never health details.

`log_audit_safe` never blocks the user's action: if writing the audit record fails,
the error is logged loudly (the Python version of "send it to the error output").
"""
from __future__ import annotations

import logging

from app import db
from app.errors import ApiError

log = logging.getLogger("medassist.audit")


def log_audit(*, actor: str, action: str, workflow_id: str | None = None, entity_type: str | None = None,
              entity_id: str | None = None, model: str | None = None, prompt_version: str | None = None,
              patient_id: str | None = None, cur=None) -> str:
    sql = "SELECT log_audit(%s, %s, %s, %s, %s, %s, %s, %s) AS audit_id"
    params = (actor, action, workflow_id, entity_type, entity_id, model, prompt_version, patient_id)
    if cur is not None:
        cur.execute(sql, params)
        return cur.fetchone()["audit_id"]
    row = db.fetch_one(sql, params)
    return row["audit_id"]


def log_audit_safe(**kwargs) -> str | None:
    try:
        return log_audit(**kwargs)
    except ApiError as exc:
        log.error("AUDIT WRITE FAILED (action=%s): %s", kwargs.get("action"), exc.message)
    except Exception as exc:  # never break the caller
        log.error("AUDIT WRITE FAILED (action=%s): %s", kwargs.get("action"), exc.__class__.__name__)
    return None
