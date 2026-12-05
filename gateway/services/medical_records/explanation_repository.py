"""Persistence for lab explanation drafts (F6): in-memory (tests / local) or PostgreSQL."""
from __future__ import annotations

import copy
import json
import uuid
from datetime import date, datetime
from typing import Any, Dict, List, Optional

from core.errors import AppError
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.store import _use_postgres

_DRAFTS_MEM: Dict[str, Dict[str, Any]] = {}
_APPROVALS_MEM: List[Dict[str, Any]] = []


def reset_explanation_memory_store() -> None:
    _DRAFTS_MEM.clear()
    _APPROVALS_MEM.clear()


def _iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)


def _from_row(row: Dict[str, Any]) -> Dict[str, Any]:
    draft = dict(row)
    sources = draft.get("sources")
    if isinstance(sources, str):
        sources = json.loads(sources)
    draft["sources"] = sources or []
    for key in ("reviewed_at", "created_at"):
        draft[key] = _iso(draft.get(key))
    return draft


def create_draft(
    *,
    patient_id: str,
    document_id: str,
    language: str,
    text: str,
    sources: List[Dict[str, Any]],
    observation_fingerprint: str,
    model: str,
    prompt_version: str,
    created_by: str,
) -> Dict[str, Any]:
    if not sources:
        # Defence in depth: the database has the same CHECK.
        raise AppError(422, "NO_SOURCES_FOUND", "An explanation needs at least one source.")
    draft = {
        "explanation_id": f"lexp_{uuid.uuid4().hex[:10]}",
        "patient_id": patient_id,
        "document_id": document_id,
        "language": language,
        "text": text,
        "sources": copy.deepcopy(sources),
        "review_status": "pending",
        "reviewed_by": None,
        "reviewed_at": None,
        "review_reason": None,
        "observation_fingerprint": observation_fingerprint,
        "model": model,
        "prompt_version": prompt_version,
        "created_by": created_by,
        "created_at": now_cairo_iso(),
    }
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                INSERT INTO lab_explanation_drafts
                (explanation_id, patient_id, document_id, language, text, sources, review_status,
                 observation_fingerprint, model, prompt_version, created_by, created_at)
                VALUES (%s, %s, %s, %s, %s, %s::jsonb, 'pending', %s, %s, %s, %s, %s)
                """,
                (
                    draft["explanation_id"], patient_id, document_id, language, text, json.dumps(sources),
                    observation_fingerprint, model, prompt_version, created_by, draft["created_at"],
                ),
            )
        return draft
    _DRAFTS_MEM[draft["explanation_id"]] = copy.deepcopy(draft)
    return draft


def get_draft(explanation_id: str) -> Optional[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM lab_explanation_drafts WHERE explanation_id = %s", (explanation_id,))
            row = cur.fetchone()
            return _from_row(row) if row else None
    draft = _DRAFTS_MEM.get(explanation_id)
    return copy.deepcopy(draft) if draft else None


def list_drafts(patient_id: str, document_id: str, language: str) -> List[Dict[str, Any]]:
    """All drafts for one patient/document/language, newest first."""
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT * FROM lab_explanation_drafts
                WHERE patient_id = %s AND document_id = %s AND language = %s
                ORDER BY created_at DESC, explanation_id DESC
                """,
                (patient_id, document_id, language),
            )
            return [_from_row(row) for row in cur.fetchall()]
    drafts = [
        copy.deepcopy(d)
        for d in _DRAFTS_MEM.values()
        if d["patient_id"] == patient_id and d["document_id"] == document_id and d["language"] == language
    ]
    drafts.sort(key=lambda d: (d["created_at"], d["explanation_id"]), reverse=True)
    return drafts


def decide_draft(
    explanation_id: str,
    *,
    status: str,
    reviewer_id: str,
    reason: Optional[str],
    edited_text: Optional[str],
) -> bool:
    """Move a PENDING draft to approved / rejected and record the shared approval row atomically.

    Returns False when the draft was not pending any more (someone decided first); nothing is written.
    """
    if status not in ("approved", "rejected"):
        raise ValueError("status must be approved or rejected")
    reviewed_at = now_cairo_iso()
    edited_fields = {"text": edited_text} if edited_text is not None else None
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                UPDATE lab_explanation_drafts
                SET review_status = %s, reviewed_by = %s, reviewed_at = %s, review_reason = %s,
                    text = COALESCE(%s, text)
                WHERE explanation_id = %s AND review_status = 'pending'
                """,
                (status, reviewer_id, reviewed_at, reason, edited_text, explanation_id),
            )
            if cur.rowcount != 1:
                return False
            cur.execute(
                """
                INSERT INTO approvals
                (approval_id, entity_type, entity_id, review_status, reviewer_id, reason, edited_fields, reviewed_at)
                VALUES (%s, 'lab_explanation', %s, %s, %s, %s, %s, %s)
                """,
                (
                    f"app_{uuid.uuid4().hex[:8]}", explanation_id, status, reviewer_id, reason,
                    json.dumps(edited_fields) if edited_fields else None, reviewed_at,
                ),
            )
        return True
    draft = _DRAFTS_MEM.get(explanation_id)
    if draft is None or draft["review_status"] != "pending":
        return False
    draft.update(
        {
            "review_status": status,
            "reviewed_by": reviewer_id,
            "reviewed_at": reviewed_at,
            "review_reason": reason,
        }
    )
    if edited_text is not None:
        draft["text"] = edited_text
    _APPROVALS_MEM.append(
        {"entity_type": "lab_explanation", "entity_id": explanation_id, "review_status": status,
         "reviewer_id": reviewer_id}
    )
    return True


def list_approval_rows() -> List[Dict[str, Any]]:
    """In-memory approval rows (tests only)."""
    return copy.deepcopy(_APPROVALS_MEM)
