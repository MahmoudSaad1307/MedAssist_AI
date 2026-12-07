"""Persistence for the lab pipeline: in-memory (tests / local) or PostgreSQL (production).

The in-memory document store lives here (routes/documents.py aliases it) so the background
processing task and the HTTP routes always see the same records.
"""
from __future__ import annotations

import copy
import uuid
from datetime import date, datetime
from typing import Any, Dict, Iterable, List, Optional

from database import get_db_cursor
from repositories.store import _use_postgres
from services.medical_records.lab_logic import get_range_status, is_eligible

DOC_MEM_STORE: Dict[str, Dict[str, Any]] = {}
_PAGES_MEM: Dict[str, List[Dict[str, Any]]] = {}
_RESULTS_MEM: Dict[str, List[Dict[str, Any]]] = {}
_REVIEW_MEM: Dict[str, Dict[str, Any]] = {}  # result_id -> review row (written by the review step)

_UPDATABLE_DOCUMENT_COLUMNS = {
    "status", "processing_step", "error_message", "page_count", "report_date", "file_size_bytes",
    "suggested_category", "suggestion_source", "suggestion_confidence",
}


def reset_lab_memory_store() -> None:
    DOC_MEM_STORE.clear()
    _PAGES_MEM.clear()
    _RESULTS_MEM.clear()
    _REVIEW_MEM.clear()


def _iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, (datetime, date)):
        return value.isoformat()
    return str(value)


def _num(value: Any) -> Optional[float]:
    return None if value is None else float(value)


def _document_from_row(row: Dict[str, Any]) -> Dict[str, Any]:
    doc = dict(row)
    for key in ("uploaded_at", "report_date"):
        doc[key] = _iso(doc.get(key))
    return doc


# ---------------------------------------------------------------- documents

def get_document(document_id: str) -> Optional[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM medical_documents WHERE document_id = %s", (document_id,))
            row = cur.fetchone()
            return _document_from_row(row) if row else None
    doc = DOC_MEM_STORE.get(document_id)
    return copy.deepcopy(doc) if doc else None


def claim_document(document_id: str, allowed_statuses: Iterable[str]) -> Optional[Dict[str, Any]]:
    """Atomically move a document to 'processing'. Returns None if it is not in an allowed status.

    This is what prevents two concurrent analyses of the same document.
    """
    allowed = list(allowed_statuses)
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                UPDATE medical_documents
                SET status = 'processing', processing_step = 'downloading', error_message = NULL
                WHERE document_id = %s AND status = ANY(%s)
                RETURNING *
                """,
                (document_id, allowed),
            )
            row = cur.fetchone()
            return _document_from_row(row) if row else None
    doc = DOC_MEM_STORE.get(document_id)
    if doc is None or doc.get("status") not in allowed:
        return None
    doc.update({"status": "processing", "processing_step": "downloading", "error_message": None})
    return copy.deepcopy(doc)


def update_document(document_id: str, **fields: Any) -> None:
    unknown = set(fields) - _UPDATABLE_DOCUMENT_COLUMNS
    if unknown or not fields:
        raise ValueError("Unsupported document fields")
    if _use_postgres():
        assignments = ", ".join(f"{column} = %s" for column in fields)  # column names are whitelisted above
        with get_db_cursor() as cur:
            cur.execute(
                f"UPDATE medical_documents SET {assignments} WHERE document_id = %s",
                (*fields.values(), document_id),
            )
        return
    doc = DOC_MEM_STORE.get(document_id)
    if doc is not None:
        doc.update(fields)


# ---------------------------------------------------------------- page text

def replace_pages(document_id: str, pages: List[Dict[str, Any]]) -> None:
    """pages: [{page_number, text, source}]"""
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("DELETE FROM medical_document_text WHERE document_id = %s", (document_id,))
            for page in pages:
                cur.execute(
                    """
                    INSERT INTO medical_document_text
                    (text_id, document_id, page_number, extracted_text, ocr_engine)
                    VALUES (%s, %s, %s, %s, %s)
                    """,
                    (
                        f"{document_id}_p{page['page_number']}",
                        document_id,
                        page["page_number"],
                        page["text"],
                        page["source"],
                    ),
                )
        return
    _PAGES_MEM[document_id] = copy.deepcopy(pages)


def get_pages(document_id: str) -> List[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                "SELECT page_number, extracted_text, ocr_engine FROM medical_document_text "
                "WHERE document_id = %s ORDER BY page_number",
                (document_id,),
            )
            return [
                {"page_number": r["page_number"], "text": r["extracted_text"], "source": r["ocr_engine"]}
                for r in cur.fetchall()
            ]
    return copy.deepcopy(_PAGES_MEM.get(document_id, []))


# ---------------------------------------------------------------- extractions

def _legacy_decimal(value: Optional[float]) -> Optional[float]:
    """The 005 columns are NUMERIC(10,3); only fill them when the value fits."""
    return value if value is not None and abs(value) < 1e7 else None


def replace_extractions(
    document_id: str,
    patient_id: str,
    rows: List[Dict[str, Any]],
    model: str,
    prompt_version: str,
) -> List[str]:
    """Replace a document's extractions. Only called for documents that were never reviewed
    (status uploaded/failed), enforced by claim_document()."""
    result_ids = [f"lab_{uuid.uuid4().hex[:10]}" for _ in rows]
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("DELETE FROM lab_extraction_results WHERE document_id = %s", (document_id,))
            for result_id, row in zip(result_ids, rows):
                observed_at = f"{row['report_date']}T00:00:00+02:00" if row.get("report_date") else None
                cur.execute(
                    """
                    INSERT INTO lab_extraction_results
                    (result_id, document_id, patient_id, test_name, extracted_value, extracted_text, unit,
                     ref_min, ref_max, source_excerpt, source_page, observed_at, model, prompt_version,
                     canonical_test_key, report_date, value_text, value_number, range_low, range_high,
                     range_text, confidence, is_uncertain)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, COALESCE(%s::timestamptz, NOW()),
                            %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        result_id, document_id, patient_id, row["test_name"],
                        _legacy_decimal(row["value_number"]), row["value_text"], row["unit"],
                        _legacy_decimal(row["range_low"]), _legacy_decimal(row["range_high"]),
                        row["source_excerpt"], row["source_page"], observed_at, model, prompt_version,
                        row["canonical_test_key"], row["report_date"], row["value_text"], row["value_number"],
                        row["range_low"], row["range_high"], row["range_text"], row["confidence"],
                        row["is_uncertain"],
                    ),
                )
        return result_ids
    _RESULTS_MEM[document_id] = [
        {**copy.deepcopy(row), "result_id": result_id, "document_id": document_id,
         "patient_id": patient_id, "model": model, "prompt_version": prompt_version}
        for result_id, row in zip(result_ids, rows)
    ]
    return result_ids


def _review_wire(review: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Wire shape of the review block. No stored review means pending."""
    if not review or review.get("status") in (None, "pending"):
        return {
            "status": "pending", "verified": None, "flag_reason": None,
            "acknowledged_uncertain": False, "reviewed_by": None, "reviewed_at": None,
        }
    verified = None
    if review["status"] in ("verified", "corrected"):
        verified = {
            "value_number": _num(review.get("verified_value_number")),
            "unit": review.get("verified_unit"),
            "low": _num(review.get("verified_low")),
            "high": _num(review.get("verified_high")),
        }
    return {
        "status": review["status"],
        "verified": verified,
        "flag_reason": review.get("flag_reason"),
        "acknowledged_uncertain": bool(review.get("acknowledged_uncertain")),
        "reviewed_by": review.get("reviewed_by"),
        "reviewed_at": _iso(review.get("reviewed_at")),
    }


def _extraction_wire(row: Dict[str, Any], review: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Shape that matches the frontend LabExtractionSchema exactly."""
    unit = (row.get("unit") or "").strip() or None
    value_text = row.get("value_text")
    if value_text is None:
        value_text = row.get("extracted_text") or ""
    value_number = row.get("value_number")
    return {
        "result_id": row["result_id"],
        "document_id": row["document_id"],
        "patient_id": row["patient_id"],
        "test_name": row["test_name"],
        "canonical_test_key": row.get("canonical_test_key"),
        "report_date": _iso(row.get("report_date")),
        "extracted": {"value_text": str(value_text), "value_number": _num(value_number), "unit": unit},
        "reference_range": {
            "low": _num(row.get("range_low")),
            "high": _num(row.get("range_high")),
            "text": row.get("range_text"),
        },
        "source_page": int(row.get("source_page") or 1),
        "source_excerpt": row.get("source_excerpt") or "",
        "confidence": _num(row.get("confidence")),
        "is_uncertain": bool(row.get("is_uncertain", True)),
        "review": _review_wire(review),
        "version": int((review or {}).get("version") or 1),
    }


def list_extractions(document_id: str) -> List[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT r.*,
                       v.status AS rv_status,
                       v.verified_value_number AS verified_value_number,
                       v.verified_unit AS verified_unit,
                       v.verified_low AS verified_low,
                       v.verified_high AS verified_high,
                       v.flag_reason AS flag_reason,
                       v.acknowledged_uncertain AS acknowledged_uncertain,
                       v.reviewed_by AS reviewed_by,
                       v.reviewed_at AS reviewed_at,
                       v.version AS rv_version
                FROM lab_extraction_results r
                LEFT JOIN lab_result_review v ON v.result_id = r.result_id
                WHERE r.document_id = %s
                ORDER BY r.source_page, r.created_at, r.result_id
                """,
                (document_id,),
            )
            items = []
            for row in cur.fetchall():
                data = dict(row)
                review = None
                if data.get("rv_status") is not None:
                    review = {
                        "status": data["rv_status"],
                        "verified_value_number": data.get("verified_value_number"),
                        "verified_unit": data.get("verified_unit"),
                        "verified_low": data.get("verified_low"),
                        "verified_high": data.get("verified_high"),
                        "flag_reason": data.get("flag_reason"),
                        "acknowledged_uncertain": data.get("acknowledged_uncertain"),
                        "reviewed_by": data.get("reviewed_by"),
                        "reviewed_at": data.get("reviewed_at"),
                        "version": data.get("rv_version"),
                    }
                items.append(_extraction_wire(data, review))
            return items
    return [_extraction_wire(row, _REVIEW_MEM.get(row["result_id"])) for row in _RESULTS_MEM.get(document_id, [])]


_EXTRACTION_JOIN_SQL = """
    SELECT r.result_id, r.document_id, r.patient_id, r.test_name, r.canonical_test_key,
           r.report_date, r.value_text, r.value_number, r.extracted_text, r.extracted_value,
           r.unit, r.range_low, r.range_high, r.ref_min, r.ref_max, r.range_text,
           r.source_page, r.source_excerpt, r.confidence, r.is_uncertain, r.observed_at,
           r.model, r.prompt_version,
           rv.status AS rv_status, rv.verified_value_number, rv.verified_unit,
           rv.verified_low, rv.verified_high, rv.flag_reason,
           rv.acknowledged_uncertain, rv.reviewed_by, rv.reviewed_at, rv.version AS rv_version
    FROM lab_extraction_results r
    LEFT JOIN lab_result_review rv ON rv.result_id = r.result_id
"""


def _row_to_extraction_wire(row: Dict[str, Any]) -> Dict[str, Any]:
    data = dict(row)
    review = None
    if data.get("rv_status") is not None:
        review = {
            "status": data["rv_status"],
            "verified_value_number": data.get("verified_value_number"),
            "verified_unit": data.get("verified_unit"),
            "verified_low": data.get("verified_low"),
            "verified_high": data.get("verified_high"),
            "flag_reason": data.get("flag_reason"),
            "acknowledged_uncertain": data.get("acknowledged_uncertain"),
            "reviewed_by": data.get("reviewed_by"),
            "reviewed_at": data.get("reviewed_at"),
            "version": data.get("rv_version"),
        }
    return _extraction_wire(data, review)


def get_extraction(result_id: str) -> Optional[Dict[str, Any]]:
    """One extraction in wire shape (with its current review state and version), or None."""
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                f"{_EXTRACTION_JOIN_SQL} WHERE r.result_id = %s LIMIT 1",
                (result_id,),
            )
            row = cur.fetchone()
            return _row_to_extraction_wire(row) if row else None
    for rows in _RESULTS_MEM.values():
        for row in rows:
            if row["result_id"] == result_id:
                return _extraction_wire(row, _REVIEW_MEM.get(result_id))
    return None


def list_patient_extractions(patient_id: str) -> List[Dict[str, Any]]:
    """Every extraction (any review state) of one patient, across documents, in wire shape.

    Callers that feed charts or explanations must filter with select_validated_observations().
    """
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                f"""
                {_EXTRACTION_JOIN_SQL}
                WHERE r.patient_id = %s
                ORDER BY r.observed_at DESC, r.created_at ASC, r.result_id ASC
                """,
                (patient_id,),
            )
            return [_row_to_extraction_wire(row) for row in cur.fetchall()]
    items: List[Dict[str, Any]] = []
    for rows in _RESULTS_MEM.values():
        for row in rows:
            if row["patient_id"] == patient_id:
                items.append(_extraction_wire(row, _REVIEW_MEM.get(row["result_id"])))
    return items


# ---------------------------------------------------------------- review state

_LEGACY_REVIEW_STATUS = {
    "pending": "pending-review",
    "corrected": "pending-review",  # a correction still needs an explicit verify
    "verified": "validated",
    "flagged": "flagged",
}


def save_review(result_id: str, review: Dict[str, Any], expected_version: int, new_version: int) -> bool:
    """Store a review decision only if the stored version is still `expected_version`.

    Returns False on a stale write (someone else reviewed first); nothing is written then.
    `review` is the wire-shaped review block produced by lab_logic.apply_review().
    """
    verified = review.get("verified") or {}
    row = {
        "status": review["status"],
        "verified_value_number": verified.get("value_number"),
        "verified_unit": verified.get("unit"),
        "verified_low": verified.get("low"),
        "verified_high": verified.get("high"),
        "flag_reason": review.get("flag_reason"),
        "acknowledged_uncertain": bool(review.get("acknowledged_uncertain")),
        "reviewed_by": review.get("reviewed_by"),
        "reviewed_at": review.get("reviewed_at"),
        "version": new_version,
    }
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                INSERT INTO lab_result_review
                (result_id, status, verified_value_number, verified_unit, verified_low, verified_high,
                 flag_reason, acknowledged_uncertain, reviewed_by, reviewed_at, version)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (result_id) DO UPDATE SET
                    status = EXCLUDED.status,
                    verified_value_number = EXCLUDED.verified_value_number,
                    verified_unit = EXCLUDED.verified_unit,
                    verified_low = EXCLUDED.verified_low,
                    verified_high = EXCLUDED.verified_high,
                    flag_reason = EXCLUDED.flag_reason,
                    acknowledged_uncertain = EXCLUDED.acknowledged_uncertain,
                    reviewed_by = EXCLUDED.reviewed_by,
                    reviewed_at = EXCLUDED.reviewed_at,
                    version = EXCLUDED.version
                WHERE lab_result_review.version = %s
                """,
                (
                    result_id, row["status"], row["verified_value_number"], row["verified_unit"],
                    row["verified_low"], row["verified_high"], row["flag_reason"],
                    row["acknowledged_uncertain"], row["reviewed_by"], row["reviewed_at"],
                    new_version, expected_version,
                ),
            )
            if cur.rowcount != 1:
                return False
            cur.execute(
                "UPDATE lab_extraction_results SET review_status = %s WHERE result_id = %s",
                (_LEGACY_REVIEW_STATUS[row["status"]], result_id),
            )
        return True
    current_version = int((_REVIEW_MEM.get(result_id) or {}).get("version") or 1)
    if current_version != expected_version:
        return False
    _REVIEW_MEM[result_id] = row
    return True


def refresh_document_status(document_id: str) -> None:
    """'validated' only when every extracted value has been verified or flagged, else 'needs-review'."""
    doc = get_document(document_id)
    if doc is None or doc["status"] not in ("needs-review", "validated"):
        return
    items = list_extractions(document_id)
    done = bool(items) and all(item["review"]["status"] in ("verified", "flagged") for item in items)
    target = "validated" if done else "needs-review"
    if target != doc["status"]:
        update_document(document_id, status=target)


_OBSERVATION_FLAG = {"below_range": "low", "above_range": "high", "within_range": "normal"}


def sync_observation(extraction: Dict[str, Any]) -> None:
    """Mirror a doctor-verified value into the shared `observations` table (PostgreSQL only).

    Replaces the old trigger, which never removed an observation after a later 'flagged' decision.
    Anything that is not currently verified (corrected, flagged, pending, or without a report date)
    is removed. The lab tables stay the source of truth: `observations` stores 2 decimals only.
    """
    if not _use_postgres():
        return
    result_id = extraction["result_id"]
    observation: Optional[Dict[str, Any]] = None
    if is_eligible(extraction) and extraction.get("report_date"):
        verified = extraction["review"]["verified"]
        value = float(verified["value_number"])
        if abs(value) < 1e8:
            def fits(number: Optional[float]) -> Optional[float]:
                return number if number is not None and abs(number) < 1e8 else None

            status = get_range_status(value, verified.get("low"), verified.get("high"))
            observation = {
                "value": value,
                "unit": verified["unit"].strip(),
                "ref_min": fits(verified.get("low")),
                "ref_max": fits(verified.get("high")),
                "flag": _OBSERVATION_FLAG.get(status),
            }
    with get_db_cursor() as cur:
        if observation is None:
            cur.execute(
                "DELETE FROM observations WHERE observation_id = %s AND source = 'lab_extraction'",
                (result_id,),
            )
            return
        cur.execute(
            """
            INSERT INTO observations
            (observation_id, patient_id, test_name, value_num, value_text, unit, ref_min, ref_max,
             flag, source, validated_by, observed_at)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, 'lab_extraction', %s, %s::timestamptz)
            ON CONFLICT (observation_id) DO UPDATE SET
                test_name = EXCLUDED.test_name, value_num = EXCLUDED.value_num,
                value_text = EXCLUDED.value_text, unit = EXCLUDED.unit, ref_min = EXCLUDED.ref_min,
                ref_max = EXCLUDED.ref_max, flag = EXCLUDED.flag, source = EXCLUDED.source,
                validated_by = EXCLUDED.validated_by, observed_at = EXCLUDED.observed_at
            """,
            (
                result_id, extraction["patient_id"], extraction["test_name"], observation["value"],
                f"{observation['value']:g}", observation["unit"], observation["ref_min"],
                observation["ref_max"], observation["flag"], extraction["review"]["reviewed_by"],
                f"{extraction['report_date']}T00:00:00+02:00",
            ),
        )

