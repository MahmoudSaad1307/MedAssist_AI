"""Medical Knowledge / RAG service (N1–N6 + X1 grounded answer).

Uses gateway/database.py (psycopg2 + pgvector) in Postgres mode and an explicit
in-memory store only when _use_postgres() is false (tests / local memory mode).
Never silently falls back to memory if Postgres fails.
"""
from __future__ import annotations

import asyncio
import copy
import logging
import math
import os
import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from pathlib import Path
from typing import Any, Dict, List, Optional
from urllib.parse import unquote, urlparse

import httpx

from clients import knowledge_providers as kp
from clients import storage_client
from core.errors import AppError
from core.time import CAIRO_TZ, now_cairo_iso
from database import get_db_cursor
from repositories.store import StoreRepository, _use_postgres
from services import knowledge_ingestion as ingestion

log = logging.getLogger("medassist.knowledge.service")

DOC_STATUSES = ("uploaded", "extracting", "chunking", "embedding", "stored", "failed")
ALLOWED_DOC_EXT = {".pdf", ".docx", ".txt"}
NO_SOURCE_MESSAGE = "No reliable source found for this question"
ANSWER_PROMPT_VERSION = "answer_v2"

_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="kdoc_ingest")

# ── Query vector cache ───────────────────────────────────────────────────────
_QUERY_CACHE_SIZE = 256
_query_cache: "OrderedDict[tuple, List[float]]" = OrderedDict()
_query_cache_lock = threading.Lock()


def clear_query_cache() -> None:
    with _query_cache_lock:
        _query_cache.clear()


# ── Explicit memory store (used ONLY when _use_postgres() is False) ──────────
_MEM_LOCK = threading.Lock()
_KNOWLEDGE_MEM_STORE: Dict[str, Any] = {
    "kdoc_seq": 0,
    "chunk_seq": 0,
    "documents": {},       # document_id -> dict
    "chunks": {},          # chunk_id -> dict
    "education_sources": [],  # list of {"document_id": ...} for N5 DOCUMENT_IN_USE checks
}


def reset_knowledge_memory_store() -> None:
    with _MEM_LOCK:
        _KNOWLEDGE_MEM_STORE["kdoc_seq"] = 0
        _KNOWLEDGE_MEM_STORE["chunk_seq"] = 0
        _KNOWLEDGE_MEM_STORE["edu_seq"] = 0
        _KNOWLEDGE_MEM_STORE["documents"] = {}
        _KNOWLEDGE_MEM_STORE["chunks"] = {}
        _KNOWLEDGE_MEM_STORE["education"] = {}
        _KNOWLEDGE_MEM_STORE["education_sources"] = []
    clear_query_cache()


# ── Config helpers ───────────────────────────────────────────────────────────
def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _rag_min_score() -> float:
    return _env_float("RAG_MIN_SCORE", 0.40)


def _rag_high_cutoff() -> float:
    return _env_float("RAG_HIGH_CUTOFF", 0.75)


def _rag_medium_cutoff() -> float:
    return _env_float("RAG_MEDIUM_CUTOFF", 0.50)


def _max_upload_bytes() -> int:
    return _env_int("KNOWLEDGE_MAX_UPLOAD_MB", 25) * 1024 * 1024


def _iso(value: Any) -> Optional[str]:
    if value is None:
        return None
    if isinstance(value, str):
        return value
    if isinstance(value, datetime):
        if value.tzinfo is None:
            value = value.replace(tzinfo=CAIRO_TZ)
        return value.astimezone(CAIRO_TZ).replace(microsecond=0).isoformat()
    return str(value)


def _vector_literal(vec: List[float]) -> str:
    return "[" + ",".join(f"{float(x):.7f}" for x in vec) + "]"


def relevance_label(score: float) -> str:
    if score >= _rag_high_cutoff():
        return "high"
    if score >= _rag_medium_cutoff():
        return "medium"
    return "low"


def source_out(r: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "document_id": r["document_id"],
        "title": r["title"],
        "organization": r["organization"],
        "year": r["year"],
        "page": r["page"],
        "topic": r["topic"],
        "url": None,
    }


def document_out(d: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "document_id": d["document_id"],
        "title": d["title"],
        "organization": d["organization"],
        "year": d["year"],
        "topic": d["topic"],
        "language": d["language"],
        "status": d["status"],
        "chunk_count": d["chunk_count"],
        "error_message": d.get("error_message"),
        "uploaded_at": _iso(d["uploaded_at"]),
    }


# ── Validation helpers ───────────────────────────────────────────────────────
def _require(body: Dict[str, Any], *fields: str) -> None:
    missing = [f for f in fields if body.get(f) is None or (isinstance(body.get(f), str) and not body.get(f).strip())]
    if missing:
        raise AppError(400, "INVALID_INPUT", "Missing required field(s)", [f"{f} is required" for f in missing])


def _check_language(value: Any, field: str = "language") -> None:
    if value is None or (isinstance(value, str) and not value.strip()):
        raise AppError(400, "INVALID_INPUT", "Missing required field(s)", [f"{field} is required"])
    if value not in ("ar", "en"):
        raise AppError(400, "UNSUPPORTED_LANGUAGE", "Language is not supported", [f"{field} must be 'ar' or 'en'"])


def _int_in_range(value: Any, field: str, lo: int, hi: int, default: Optional[int] = None) -> int:
    if value is None:
        if default is None:
            raise AppError(400, "INVALID_INPUT", "Missing required field(s)", [f"{field} is required"])
        return default
    if isinstance(value, bool) or not isinstance(value, int):
        raise AppError(400, "INVALID_INPUT", f"{field} must be a whole number", [f"{field} must be an integer"])
    if not lo <= value <= hi:
        raise AppError(400, "INVALID_INPUT", f"{field} is out of range", [f"{field} must be between {lo} and {hi}"])
    return value


def _max_len(value: Optional[str], field: str, limit: int) -> None:
    if value is not None and len(value) > limit:
        raise AppError(400, "INVALID_INPUT", f"{field} is too long", [f"{field} must be at most {limit} characters"])


def _check_enum(value: Any, allowed: tuple, field: str, *, allow_none: bool = False) -> None:
    if value is None and allow_none:
        return
    if value not in allowed:
        raise AppError(400, "INVALID_INPUT", f"{field} has a wrong value", [f"{field} must be one of: {', '.join(allowed)}"])


# ── Storage reading helpers (uses gateway/clients/storage_client.py) ─────────
def file_extension(url_or_name: Optional[str]) -> str:
    if not url_or_name:
        return ""
    path = urlparse(url_or_name).path if "://" in url_or_name else url_or_name
    return Path(unquote(path)).suffix.lower()


def _raw_object_path(url: str) -> Optional[str]:
    """If URL points at /api/files/raw/<object_path>, extract <object_path> for direct storage_client access."""
    try:
        path = unquote(urlparse(url).path)
    except ValueError:
        return None
    prefix = "/api/files/raw/"
    if path.startswith(prefix):
        rel = path[len(prefix) :].lstrip("/")
        return rel or None
    return None


def _run_async(coro):
    try:
        asyncio.get_running_loop()
    except RuntimeError:
        return asyncio.run(coro)
    with ThreadPoolExecutor(max_workers=1) as pool:
        return pool.submit(lambda: asyncio.run(coro)).result()


def _file_exists(url: str) -> bool:
    obj_path = _raw_object_path(url)
    if obj_path is not None:
        try:
            _run_async(storage_client.download_object(obj_path))
            return True
        except AppError:
            return False
    from core.safe_http import safe_head_or_probe

    return safe_head_or_probe(url, timeout=10.0)


def _read_bytes(url: str) -> bytes:
    max_bytes = _max_upload_bytes()
    obj_path = _raw_object_path(url)
    if obj_path is not None:
        try:
            data, _ = _run_async(storage_client.download_object(obj_path))
        except AppError as exc:
            raise ingestion.ExtractionError(exc.error) from exc
        if len(data) > max_bytes:
            raise ingestion.ExtractionError("File is too large")
        return data

    from core.safe_http import safe_download_bytes

    try:
        return safe_download_bytes(url, max_bytes=max_bytes, timeout=60.0)
    except AppError as exc:
        raise ingestion.ExtractionError(exc.error) from exc


def _audit_safe(**kwargs) -> None:
    try:
        StoreRepository.write_audit(**kwargs)
    except Exception as exc:
        log.error("AUDIT WRITE FAILED (action=%s): %s", kwargs.get("action"), exc.__class__.__name__)


# ── N1: Retrieval & Search ───────────────────────────────────────────────────
def _query_vector(query: str, workflow_id: str) -> List[float]:
    cfg = kp.get_embedding_config()
    key = (cfg["provider"], cfg["model"], " ".join(query.split()))
    with _query_cache_lock:
        vec = _query_cache.get(key)
        if vec is not None:
            _query_cache.move_to_end(key)
            return vec
    vec = kp.embed_knowledge_texts([query], "query", workflow_id=workflow_id)[0]
    with _query_cache_lock:
        _query_cache[key] = vec
        while len(_query_cache) > _QUERY_CACHE_SIZE:
            _query_cache.popitem(last=False)
    return vec


def _cosine(a: List[float], b: List[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a)) or 1.0
    nb = math.sqrt(sum(y * y for y in b)) or 1.0
    return dot / (na * nb)


def retrieve(
    query: str,
    *,
    top_k: int = 5,
    organization: Optional[str] = None,
    topic: Optional[str] = None,
    year_from: Optional[int] = None,
    workflow_id: str = "knowledge-search",
) -> List[Dict[str, Any]]:
    vec = _query_vector(query, workflow_id)
    min_score = _rag_min_score()

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT c.chunk_id, c.text, c.page, d.document_id, d.title, d.organization,
                       d.year, d.topic, d.language,
                       1 - (c.embedding <=> %(q)s::vector) AS score
                  FROM knowledge_chunks c
                  JOIN knowledge_documents d ON d.document_id = c.document_id
                 WHERE c.embedding IS NOT NULL
                   AND d.status = 'stored'
                   AND (%(org)s::text IS NULL OR d.organization ILIKE %(org)s)
                   AND (%(topic)s::text IS NULL OR d.topic ILIKE %(topic)s)
                   AND (%(year)s::int IS NULL OR d.year >= %(year)s)
                 ORDER BY c.embedding <=> %(q)s::vector
                 LIMIT %(k)s
                """,
                {
                    "q": _vector_literal(vec),
                    "org": organization,
                    "topic": topic,
                    "year": year_from,
                    "k": top_k,
                },
            )
            rows = [dict(r) for r in cur.fetchall()]
    else:
        with _MEM_LOCK:
            rows = []
            for c in _KNOWLEDGE_MEM_STORE["chunks"].values():
                if not c.get("embedding"):
                    continue
                d = _KNOWLEDGE_MEM_STORE["documents"].get(c["document_id"])
                if not d or d["status"] != "stored":
                    continue
                if organization and (d.get("organization") or "").lower() != organization.lower():
                    continue
                if topic and (d.get("topic") or "").lower() != topic.lower():
                    continue
                if year_from is not None and (d.get("year") is None or d["year"] < year_from):
                    continue
                score = _cosine(vec, c["embedding"])
                rows.append(
                    {
                        "chunk_id": c["chunk_id"],
                        "text": c["text"],
                        "page": c["page"],
                        "document_id": d["document_id"],
                        "title": d["title"],
                        "organization": d["organization"],
                        "year": d["year"],
                        "topic": d["topic"],
                        "language": d["language"],
                        "score": score,
                    }
                )
            rows.sort(key=lambda r: r["score"], reverse=True)
            rows = rows[:top_k]

    for r in rows:
        r["score"] = round(max(0.0, min(1.0, float(r["score"]))), 4)
    return [r for r in rows if r["score"] >= min_score]


def _search_params(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "query")
    _check_language(body.get("language"))
    _max_len(body["query"], "query", 500)
    filters = body.get("filters")
    if filters is None:
        raise AppError(400, "INVALID_INPUT", "Missing required field(s)", ["filters is required (inner values may be null)"])
    if not isinstance(filters, dict):
        raise AppError(400, "INVALID_INPUT", "filters must be an object", ["filters must be an object"])
    year_from = filters.get("year_from")
    if year_from is not None and (isinstance(year_from, bool) or not isinstance(year_from, int)):
        raise AppError(400, "INVALID_INPUT", "filters.year_from must be a number", ["filters.year_from must be an integer"])
    return {
        "top_k": _int_in_range(body.get("top_k"), "top_k", 1, 10, default=5),
        "organization": filters.get("organization") or None,
        "topic": filters.get("topic") or None,
        "year_from": year_from,
    }


def search(body: Dict[str, Any]) -> Dict[str, Any]:
    params = _search_params(body)
    rows = retrieve(body["query"], **params)
    if not rows:
        return {
            "query": body["query"],
            "answerable": False,
            "message": NO_SOURCE_MESSAGE,
            "results": [],
            "total": 0,
        }
    results = [
        {
            "chunk_id": r["chunk_id"],
            "text": r["text"],
            "score": r["score"],
            "relevance_label": relevance_label(r["score"]),
            "source": source_out(r),
        }
        for r in rows
    ]
    return {
        "query": body["query"],
        "answerable": True,
        "message": None,
        "results": results,
        "total": len(results),
    }


# ── N2–N6: Document ingestion & management ───────────────────────────────────
def _get_doc_raw(document_id: str) -> Optional[Dict[str, Any]]:
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM knowledge_documents WHERE document_id = %s", (document_id,))
            row = cur.fetchone()
            return dict(row) if row else None
    with _MEM_LOCK:
        doc = _KNOWLEDGE_MEM_STORE["documents"].get(document_id)
        return copy.deepcopy(doc) if doc else None


def _set_status(document_id: str, status: str, **extra: Any) -> None:
    if _use_postgres():
        sets = ["status = %(status)s"] + [f"{k} = %({k})s" for k in extra]
        with get_db_cursor() as cur:
            cur.execute(
                f"UPDATE knowledge_documents SET {', '.join(sets)} WHERE document_id = %(id)s",
                {"status": status, "id": document_id, **extra},
            )
        return
    with _MEM_LOCK:
        doc = _KNOWLEDGE_MEM_STORE["documents"].get(document_id)
        if doc is not None:
            doc["status"] = status
            doc.update(extra)
            doc["updated_at"] = now_cairo_iso()


def _store_hash(document_id: str, digest: str) -> None:
    if _use_postgres():
        try:
            with get_db_cursor() as cur:
                cur.execute(
                    "UPDATE knowledge_documents SET file_hash = %s WHERE document_id = %s",
                    (digest, document_id),
                )
        except Exception as exc:
            if getattr(exc, "pgcode", None) == "23505":
                log.warning("Document %s matches an existing document hash; hash not updated", document_id)
                return
            raise
        return
    with _MEM_LOCK:
        doc = _KNOWLEDGE_MEM_STORE["documents"].get(document_id)
        if doc is not None:
            doc["file_hash"] = digest


def _safe_fail(document_id: str, message: str) -> None:
    try:
        _set_status(document_id, "failed", error_message=message[:300])
    except Exception:
        log.error("Could not mark document %s as failed", document_id)


def ingest_document(document_id: str) -> None:
    """Download -> extract -> chunk -> embed -> store. Updates status at every step. Never raises."""
    try:
        doc = _get_doc_raw(document_id)
        if not doc:
            return
        _set_status(document_id, "extracting", error_message=None)
        ext = file_extension(doc.get("original_filename")) or file_extension(doc.get("file_url"))
        data = _read_bytes(doc["file_url"])
        if not doc.get("file_hash"):
            _store_hash(document_id, ingestion.file_sha256(data))

        pages = ingestion.extract_pages(data, ext)
        if not pages:
            raise ingestion.ExtractionError("No text found (a scanned PDF needs OCR first)")

        _set_status(document_id, "chunking")
        chunks = ingestion.chunk_pages(pages)
        if not chunks:
            raise ingestion.ExtractionError("No text found after chunking")

        _set_status(document_id, "embedding")
        cfg = kp.get_embedding_config()
        vectors = kp.embed_knowledge_texts(
            [c[1] for c in chunks],
            "passage",
            workflow_id="knowledge-documents-create",
            actor=doc.get("uploaded_by") or "system",
        )

        if _use_postgres():
            from psycopg2.extras import execute_values

            with get_db_cursor() as cur:
                cur.execute("DELETE FROM knowledge_chunks WHERE document_id = %s", (document_id,))
                rows_to_insert = [
                    (document_id, idx, page, text, _vector_literal(vec), cfg["model"])
                    for idx, ((page, text), vec) in enumerate(zip(chunks, vectors), start=1)
                ]
                execute_values(
                    cur,
                    """
                    INSERT INTO knowledge_chunks
                    (document_id, chunk_index, page, text, embedding, embedding_model)
                    VALUES %s
                    """,
                    rows_to_insert,
                    template="(%s, %s, %s, %s, %s::vector, %s)",
                )
                cur.execute(
                    """
                    UPDATE knowledge_documents
                       SET status = 'stored', chunk_count = %s, error_message = NULL
                     WHERE document_id = %s
                    """,
                    (len(chunks), document_id),
                )
        else:
            with _MEM_LOCK:
                to_del = [cid for cid, ch in _KNOWLEDGE_MEM_STORE["chunks"].items() if ch["document_id"] == document_id]
                for cid in to_del:
                    del _KNOWLEDGE_MEM_STORE["chunks"][cid]
                for idx, ((page, text), vec) in enumerate(zip(chunks, vectors), start=1):
                    _KNOWLEDGE_MEM_STORE["chunk_seq"] += 1
                    cid = f"chunk_{_KNOWLEDGE_MEM_STORE['chunk_seq']:06d}"
                    _KNOWLEDGE_MEM_STORE["chunks"][cid] = {
                        "chunk_id": cid,
                        "document_id": document_id,
                        "chunk_index": idx,
                        "page": page,
                        "text": text,
                        "embedding": vec,
                        "embedding_model": cfg["model"],
                        "created_at": now_cairo_iso(),
                    }
                d = _KNOWLEDGE_MEM_STORE["documents"].get(document_id)
                if d is not None:
                    d["status"] = "stored"
                    d["chunk_count"] = len(chunks)
                    d["error_message"] = None
                    d["updated_at"] = now_cairo_iso()

        _audit_safe(
            actor=doc.get("uploaded_by") or "system",
            action="document_ingested",
            workflow_id="knowledge-documents-create",
            entity_type="knowledge_document",
            entity_id=document_id,
            model=cfg["model"],
        )
    except ingestion.ExtractionError as exc:
        log.warning("Ingestion of %s failed: %s", document_id, exc)
        _safe_fail(document_id, str(exc))
    except AppError as exc:
        log.warning("Ingestion of %s failed: %s", document_id, exc.error)
        _safe_fail(document_id, exc.error)
    except Exception as exc:
        log.exception("Ingestion of %s crashed", document_id)
        _safe_fail(document_id, f"Unexpected error ({exc.__class__.__name__})")


def submit_ingest(document_id: str):
    from worker import enqueue_knowledge_ingest

    return enqueue_knowledge_ingest(document_id)


def _duplicate_error(existing: Dict[str, Any]) -> AppError:
    hint = " It failed earlier: use the reingest endpoint (N6)." if existing.get("status") == "failed" else ""
    return AppError(
        409,
        "DUPLICATE_DOCUMENT",
        "This exact file is already in the knowledge base",
        [f"existing document_id: {existing['document_id']} ({existing.get('title')}, status {existing.get('status')}).{hint}"],
    )


def create_document(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "file_url", "title", "language")
    _check_enum(body["language"], ("ar", "en"), "language")
    year = body.get("year")
    if year is not None and (isinstance(year, bool) or not isinstance(year, int) or not 1900 <= year <= 2100):
        raise AppError(400, "INVALID_INPUT", "year has a wrong value", ["year must be a number between 1900 and 2100"])

    ext = file_extension(body.get("original_filename")) or file_extension(body["file_url"])
    if ext not in ALLOWED_DOC_EXT:
        raise AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, DOCX or TXT files are supported")

    if not _file_exists(body["file_url"]):
        raise AppError(404, "FILE_NOT_FOUND", "file_url cannot be downloaded")

    try:
        digest = ingestion.file_sha256(_read_bytes(body["file_url"]))
    except ingestion.ExtractionError as exc:
        raise AppError(404, "FILE_NOT_FOUND", f"file_url cannot be downloaded ({exc})") from exc

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT document_id, title, status FROM knowledge_documents WHERE file_hash = %s", (digest,))
            existing = cur.fetchone()
            if existing:
                raise _duplicate_error(dict(existing))
            try:
                cur.execute(
                    """
                    INSERT INTO knowledge_documents
                    (title, organization, year, topic, language, original_filename,
                     file_url, status, uploaded_by, file_hash)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, 'uploaded', %s, %s)
                    RETURNING document_id, status
                    """,
                    (
                        body["title"],
                        body.get("organization"),
                        year,
                        body.get("topic"),
                        body["language"],
                        body.get("original_filename"),
                        body["file_url"],
                        body.get("uploaded_by"),
                        digest,
                    ),
                )
                row = dict(cur.fetchone())
            except Exception as exc:
                if getattr(exc, "pgcode", None) == "23505":
                    raise _duplicate_error({"document_id": "existing", "title": body["title"], "status": "unknown"}) from exc
                raise
    else:
        with _MEM_LOCK:
            for d in _KNOWLEDGE_MEM_STORE["documents"].values():
                if d.get("file_hash") == digest:
                    raise _duplicate_error(d)
            _KNOWLEDGE_MEM_STORE["kdoc_seq"] += 1
            doc_id = f"kdoc_{_KNOWLEDGE_MEM_STORE['kdoc_seq']:04d}"
            now = now_cairo_iso()
            _KNOWLEDGE_MEM_STORE["documents"][doc_id] = {
                "document_id": doc_id,
                "title": body["title"],
                "organization": body.get("organization"),
                "year": year,
                "topic": body.get("topic"),
                "language": body["language"],
                "original_filename": body.get("original_filename"),
                "file_url": body["file_url"],
                "file_hash": digest,
                "status": "uploaded",
                "chunk_count": 0,
                "error_message": None,
                "uploaded_by": body.get("uploaded_by"),
                "uploaded_at": now,
                "updated_at": now,
            }
            row = {"document_id": doc_id, "status": "uploaded"}

    _audit_safe(
        actor=body.get("uploaded_by") or "system",
        action="document_uploaded",
        workflow_id="knowledge-documents-create",
        entity_type="knowledge_document",
        entity_id=row["document_id"],
    )
    submit_ingest(row["document_id"])
    return {"document_id": row["document_id"], "status": row["status"]}


def list_documents(body: Dict[str, Any]) -> Dict[str, Any]:
    _check_enum(body.get("status"), DOC_STATUSES, "status", allow_none=True)
    limit = _int_in_range(body.get("limit"), "limit", 1, 100, default=50)
    status_f = body.get("status")
    topic_f = body.get("topic")

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                SELECT * FROM knowledge_documents
                 WHERE (%s::text IS NULL OR status = %s)
                   AND (%s::text IS NULL OR topic = %s)
                 ORDER BY uploaded_at DESC, document_id DESC
                 LIMIT %s
                """,
                (status_f, status_f, topic_f, topic_f, limit),
            )
            rows = [dict(r) for r in cur.fetchall()]
    else:
        with _MEM_LOCK:
            rows = list(_KNOWLEDGE_MEM_STORE["documents"].values())
            if status_f:
                rows = [d for d in rows if d["status"] == status_f]
            if topic_f:
                rows = [d for d in rows if d.get("topic") == topic_f]
            rows.sort(key=lambda d: (d["uploaded_at"], d["document_id"]), reverse=True)
            rows = [copy.deepcopy(d) for d in rows[:limit]]

    items = [document_out(r) for r in rows]
    return {"items": items, "total": len(items)}


def get_document(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "document_id")
    doc = _get_doc_raw(body["document_id"])
    if not doc:
        raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
    return document_out(doc)


def update_document(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "document_id")
    doc_id = body["document_id"]
    updates: Dict[str, Any] = {}

    if "title" in body:
        title = (body.get("title") or "").strip() if isinstance(body.get("title"), str) else ""
        if not title:
            raise AppError(400, "INVALID_INPUT", "title cannot be empty", ["title is required"])
        _max_len(title, "title", 300)
        updates["title"] = title

    if "organization" in body:
        org = body.get("organization")
        if org is not None:
            if not isinstance(org, str):
                raise AppError(400, "INVALID_INPUT", "organization must be text", ["organization must be a string"])
            org = org.strip() or None
            _max_len(org, "organization", 200)
        updates["organization"] = org

    if "year" in body:
        year = body.get("year")
        if year is not None and (isinstance(year, bool) or not isinstance(year, int) or not 1900 <= year <= 2100):
            raise AppError(400, "INVALID_INPUT", "year has a wrong value", ["year must be a number between 1900 and 2100"])
        updates["year"] = year

    if "topic" in body:
        topic = body.get("topic")
        if topic is not None:
            if not isinstance(topic, str):
                raise AppError(400, "INVALID_INPUT", "topic must be text", ["topic must be a string"])
            topic = topic.strip() or None
            _max_len(topic, "topic", 120)
        updates["topic"] = topic

    if "language" in body:
        _check_enum(body.get("language"), ("ar", "en"), "language")
        updates["language"] = body["language"]

    if not updates:
        raise AppError(400, "INVALID_INPUT", "No document metadata fields provided to update")

    if _use_postgres():
        sets = [f"{col} = %({col})s" for col in updates]
        with get_db_cursor() as cur:
            cur.execute(
                f"""
                UPDATE knowledge_documents
                   SET {', '.join(sets)}
                 WHERE document_id = %(document_id)s
                RETURNING *
                """,
                {"document_id": doc_id, **updates},
            )
            row = cur.fetchone()
            if not row:
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            updated = dict(row)
    else:
        with _MEM_LOCK:
            doc = _KNOWLEDGE_MEM_STORE["documents"].get(doc_id)
            if not doc:
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            doc.update(updates)
            doc["updated_at"] = now_cairo_iso()
            updated = copy.deepcopy(doc)

    _audit_safe(
        actor=body.get("actor") or "system",
        action="document_updated",
        workflow_id="knowledge-documents-update",
        entity_type="knowledge_document",
        entity_id=doc_id,
    )
    return document_out(updated)


def delete_document(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "document_id")
    doc_id = body["document_id"]

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT document_id FROM knowledge_documents WHERE document_id = %s FOR UPDATE", (doc_id,))
            if not cur.fetchone():
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            cur.execute("SELECT 1 FROM education_sources WHERE document_id = %s LIMIT 1", (doc_id,))
            if cur.fetchone():
                raise AppError(409, "DOCUMENT_IN_USE", "Educational content still cites this document")
            cur.execute("DELETE FROM knowledge_documents WHERE document_id = %s", (doc_id,))
    else:
        with _MEM_LOCK:
            if doc_id not in _KNOWLEDGE_MEM_STORE["documents"]:
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            if any(s["document_id"] == doc_id for s in _KNOWLEDGE_MEM_STORE["education_sources"]):
                raise AppError(409, "DOCUMENT_IN_USE", "Educational content still cites this document")
            del _KNOWLEDGE_MEM_STORE["documents"][doc_id]
            to_del = [cid for cid, ch in _KNOWLEDGE_MEM_STORE["chunks"].items() if ch["document_id"] == doc_id]
            for cid in to_del:
                del _KNOWLEDGE_MEM_STORE["chunks"][cid]

    _audit_safe(
        actor=body.get("actor") or "system",
        action="document_deleted",
        workflow_id="knowledge-documents-delete",
        entity_type="knowledge_document",
        entity_id=doc_id,
    )
    return {"document_id": doc_id, "deleted": True}


def reingest_document(body: Dict[str, Any]) -> Dict[str, Any]:
    _require(body, "document_id")
    doc_id = body["document_id"]

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT document_id FROM knowledge_documents WHERE document_id = %s FOR UPDATE", (doc_id,))
            if not cur.fetchone():
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            cur.execute("DELETE FROM knowledge_chunks WHERE document_id = %s", (doc_id,))
            cur.execute(
                """
                UPDATE knowledge_documents
                   SET status = 'uploaded', chunk_count = 0, error_message = NULL
                 WHERE document_id = %s
                """,
                (doc_id,),
            )
    else:
        with _MEM_LOCK:
            doc = _KNOWLEDGE_MEM_STORE["documents"].get(doc_id)
            if not doc:
                raise AppError(404, "DOCUMENT_NOT_FOUND", "Document not found")
            to_del = [cid for cid, ch in _KNOWLEDGE_MEM_STORE["chunks"].items() if ch["document_id"] == doc_id]
            for cid in to_del:
                del _KNOWLEDGE_MEM_STORE["chunks"][cid]
            doc["status"] = "uploaded"
            doc["chunk_count"] = 0
            doc["error_message"] = None
            doc["updated_at"] = now_cairo_iso()

    _audit_safe(
        actor=body.get("actor") or "system",
        action="document_reingest",
        workflow_id="knowledge-documents-reingest",
        entity_type="knowledge_document",
        entity_id=doc_id,
    )
    submit_ingest(doc_id)
    return {"document_id": doc_id, "status": "uploaded"}


# ── X1: Grounded clinician answer ────────────────────────────────────────────
ANSWER_SCHEMA = {
    "type": "object",
    "additionalProperties": False,
    "properties": {
        "answerable": {"type": "boolean"},
        "answer": {"type": ["string", "null"]},
        "used_chunk_ids": {"type": "array", "items": {"type": "string"}},
    },
    "required": ["answerable", "answer", "used_chunk_ids"],
}

ANSWER_SYSTEM = (
    "You answer a clinician's question using ONLY the passages provided. Each passage starts with its "
    "chunk_id in square brackets; put the chunk_ids you used in used_chunk_ids, exactly as written.\n"
    "When to answer: if the passages explain what the question asks about (what a test measures, what a "
    "term means, what a guideline recommends, what a result can indicate, how a test is prepared for), "
    "set answerable=true and answer from them, even if they cover only part of the question; say briefly "
    "which part they do not cover. Questions may be worded by a patient (\"Do I need to...\"); answer them "
    "with what the passages say. Explaining what the passages say a result can mean is not a diagnosis. "
    "Passages may be in a different language from the question; use them anyway.\n"
    "When to decline: set answerable=false and answer=null if the passages do not directly address the "
    "specific thing asked. Passages that only mention the same condition, test or drug class are NOT enough. "
    "Always decline when the question asks for a dose, a drug or treatment regimen, a treatment duration, "
    "or whether a person should start, stop, switch or change a medicine or its dose, unless a passage "
    "states that exact point explicitly. A general statement that treatment is long-term or ongoing does "
    "not answer whether one person may stop it. Never fill gaps from general knowledge.\n"
    "Answer in the requested language, in plain, neutral wording. This is decision support for a doctor, "
    "not advice to a patient."
)


def _chunk_ref(value: Any) -> str:
    return str(value).strip().strip("[]()").strip()


def answer(body: Dict[str, Any]) -> Dict[str, Any]:
    """Retrieval + grounded clinician answer with explicit decline_reason & passage fallback."""
    params = _search_params(body)
    rows = retrieve(body["query"], workflow_id="knowledge-answer", **params)
    base: Dict[str, Any] = {
        "query": body["query"],
        "answerable": False,
        "answer": None,
        "message": NO_SOURCE_MESSAGE,
        "citations": [],
        "model": None,
        "prompt_version": ANSWER_PROMPT_VERSION,
        "decline_reason": "no_passages",
    }
    if not rows:
        return base

    passages = "\n\n".join(f"[{r['chunk_id']}] ({r['title']}, p.{r['page']}): {r['text']}" for r in rows)
    try:
        res = kp.generate_knowledge_llm(
            workflow_id="knowledge-answer",
            prompt_version=ANSWER_PROMPT_VERSION,
            system_prompt=ANSWER_SYSTEM,
            user_prompt=f"Language: {body['language']}\nQuestion: {body['query']}\n\nPassages:\n{passages}",
            response_schema=ANSWER_SCHEMA,
            temperature=0.1,
            actor=body.get("actor") or "system",
        )
    except AppError as exc:
        if exc.status_code not in (502, 503):
            raise
        base.update(
            message=f"The AI service is unavailable ({exc.error}). No answer was generated; read the cited passages directly.",
            citations=[
                {"chunk_id": r["chunk_id"], "score": r["score"], "source": source_out(r), "text": r["text"]}
                for r in rows
            ],
            fallback=True,
            decline_reason="ai_unavailable",
        )
        return base

    out = res["output"]
    base["model"] = res["model"]
    if not out.get("answerable") or not (out.get("answer") or "").strip():
        base["decline_reason"] = "not_in_passages"
        return base

    by_id = {r["chunk_id"]: r for r in rows}
    used = list(
        {_chunk_ref(c): by_id[_chunk_ref(c)] for c in out.get("used_chunk_ids", []) if _chunk_ref(c) in by_id}.values()
    ) or rows
    base.update(
        answerable=True,
        answer=out["answer"].strip(),
        message=None,
        decline_reason=None,
        citations=[{"chunk_id": r["chunk_id"], "score": r["score"], "source": source_out(r)} for r in used],
    )
    return base
