"""Nourhan: knowledge base / RAG (N1-N6) + grounded answer (addition).

Search = cosine similarity in pgvector between the query embedding and stored chunk
embeddings. Passages are returned exactly as stored. Below RAG_MIN_SCORE nothing is
returned and `answerable` is false ("decline instead of guessing").
"""
from __future__ import annotations

import logging
import threading
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor

import psycopg

from app import db
from app.config import settings
from app.errors import ApiError, conflict, invalid_input, not_found
from app.providers import embeddings, llm
from app.services import ingestion
from app.services.audit import log_audit_safe
from app.storage import ALLOWED_DOC_EXT, FileFetchError, file_exists, file_extension, read_bytes
from app.timeutil import iso
from app.validation import check_enum, check_language, int_in_range, max_len, require

log = logging.getLogger("medassist.knowledge")

DOC_STATUSES = ("uploaded", "extracting", "chunking", "embedding", "stored", "failed")
NO_SOURCE_MESSAGE = "No reliable source found for this question"

# "Respond first, then continue": ingestion runs here after the 202 is returned.
_executor = ThreadPoolExecutor(max_workers=2, thread_name_prefix="ingest")


def relevance_label(score: float) -> str:
    if score >= settings.RAG_HIGH_CUTOFF:
        return "high"
    if score >= settings.RAG_MEDIUM_CUTOFF:
        return "medium"
    return "low"


def source_out(r: dict) -> dict:
    return {"document_id": r["document_id"], "title": r["title"], "organization": r["organization"],
            "year": r["year"], "page": r["page"], "topic": r["topic"], "url": None}


def document_out(d: dict) -> dict:
    return {"document_id": d["document_id"], "title": d["title"], "organization": d["organization"],
            "year": d["year"], "topic": d["topic"], "language": d["language"], "status": d["status"],
            "chunk_count": d["chunk_count"], "error_message": d["error_message"],
            "uploaded_at": iso(d["uploaded_at"])}


# --------------------------------------------------------------------------- N1
# Query vectors are cached: the doctor UI (and the evaluation) usually runs search and answer for the
# same question, and every embedding call counts against the provider's rate limit.
_QUERY_CACHE_SIZE = 256
_query_cache: "OrderedDict[tuple, list[float]]" = OrderedDict()
_query_cache_lock = threading.Lock()


def _query_vector(query: str, workflow_id: str) -> list[float]:
    key = (settings.EMBEDDING_PROVIDER, settings.EMBEDDING_MODEL, " ".join(query.split()))
    with _query_cache_lock:
        vec = _query_cache.get(key)
        if vec is not None:
            _query_cache.move_to_end(key)
            return vec
    vec = embeddings.embed([query], "query", workflow_id=workflow_id)[0]
    with _query_cache_lock:
        _query_cache[key] = vec
        while len(_query_cache) > _QUERY_CACHE_SIZE:
            _query_cache.popitem(last=False)
    return vec


def clear_query_cache() -> None:
    with _query_cache_lock:
        _query_cache.clear()


def retrieve(query: str, *, top_k: int = 5, organization: str | None = None, topic: str | None = None,
             year_from: int | None = None, workflow_id: str = "knowledge-search") -> list[dict]:
    """Shared retrieval used by N1, N9 and the answer endpoint. Returns rows with score."""
    vec = _query_vector(query, workflow_id)
    rows = db.fetch_all(
        """SELECT c.chunk_id, c.text, c.page, d.document_id, d.title, d.organization, d.year, d.topic, d.language,
                  1 - (c.embedding <=> %(q)s::vector) AS score
             FROM knowledge_chunks c JOIN knowledge_documents d ON d.document_id = c.document_id
            WHERE c.embedding IS NOT NULL AND d.status = 'stored'
              AND (%(org)s::text IS NULL OR d.organization ILIKE %(org)s)
              AND (%(topic)s::text IS NULL OR d.topic ILIKE %(topic)s)
              AND (%(year)s::int IS NULL OR d.year >= %(year)s)
            ORDER BY c.embedding <=> %(q)s::vector
            LIMIT %(k)s""",
        {"q": db.vector_literal(vec), "org": organization, "topic": topic, "year": year_from, "k": top_k},
    )
    for r in rows:
        r["score"] = round(max(0.0, min(1.0, float(r["score"]))), 4)
    return [r for r in rows if r["score"] >= settings.RAG_MIN_SCORE]


def _search_params(body: dict) -> dict:
    require(body, "query")
    if body.get("language") is None:
        raise invalid_input("Missing required field(s)", ["language is required"])
    check_language(body["language"])
    max_len(body["query"], "query", 500)
    filters = body.get("filters")
    if filters is None:
        raise invalid_input("Missing required field(s)", ["filters is required (inner values may be null)"])
    if not isinstance(filters, dict):
        raise invalid_input("filters must be an object", ["filters must be an object"])
    year_from = filters.get("year_from")
    if year_from is not None and (isinstance(year_from, bool) or not isinstance(year_from, int)):
        raise invalid_input("filters.year_from must be a number", ["filters.year_from must be an integer"])
    return {"top_k": int_in_range(body.get("top_k"), "top_k", 1, 10, default=5),
            "organization": filters.get("organization") or None, "topic": filters.get("topic") or None,
            "year_from": year_from}


def search(body: dict) -> dict:
    params = _search_params(body)
    rows = retrieve(body["query"], **params)
    if not rows:
        return {"query": body["query"], "answerable": False, "message": NO_SOURCE_MESSAGE, "results": [], "total": 0}
    results = [{"chunk_id": r["chunk_id"], "text": r["text"], "score": r["score"],
                "relevance_label": relevance_label(r["score"]), "source": source_out(r)} for r in rows]
    return {"query": body["query"], "answerable": True, "message": None, "results": results, "total": len(results)}


# --------------------------------------------------------------------------- N2 + pipeline
def _set_status(document_id: str, status: str, **extra) -> None:
    sets = ["status = %(status)s"] + [f"{k} = %({k})s" for k in extra]
    db.fetch_one(f"UPDATE knowledge_documents SET {', '.join(sets)} WHERE document_id = %(id)s RETURNING document_id",
                 {"status": status, "id": document_id, **extra})


def ingest_document(document_id: str) -> None:
    """Download -> extract -> chunk -> embed -> store. Updates status at every step. Never raises."""
    try:
        doc = db.fetch_one("SELECT * FROM knowledge_documents WHERE document_id = %s", (document_id,))
        if not doc:
            return
        _set_status(document_id, "extracting", error_message=None)
        ext = file_extension(doc["original_filename"]) or file_extension(doc["file_url"])
        try:
            data = read_bytes(doc["file_url"])
        except FileFetchError as exc:
            raise ingestion.ExtractionError(str(exc))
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
        vectors = embeddings.embed([c[1] for c in chunks], "passage", workflow_id="knowledge-documents-create",
                                   actor=doc["uploaded_by"] or "system")
        with db.transaction() as cur:
            cur.execute("DELETE FROM knowledge_chunks WHERE document_id = %s", (document_id,))
            for idx, ((page, text), vec) in enumerate(zip(chunks, vectors), start=1):
                cur.execute("""INSERT INTO knowledge_chunks (document_id, chunk_index, page, text, embedding,
                                                             embedding_model)
                               VALUES (%s, %s, %s, %s, %s::vector, %s)""",
                            (document_id, idx, page, text, db.vector_literal(vec), settings.EMBEDDING_MODEL))
            cur.execute("""UPDATE knowledge_documents SET status = 'stored', chunk_count = %s, error_message = NULL
                           WHERE document_id = %s""", (len(chunks), document_id))
        log_audit_safe(actor=doc["uploaded_by"] or "system", action="document_ingested",
                       workflow_id="knowledge-documents-create", entity_type="knowledge_document",
                       entity_id=document_id, model=settings.EMBEDDING_MODEL)
        log.info("Document %s stored with %d chunks", document_id, len(chunks))
    except ingestion.ExtractionError as exc:
        log.warning("Ingestion of %s failed: %s", document_id, exc)
        _safe_fail(document_id, str(exc))
    except ApiError as exc:
        log.warning("Ingestion of %s failed: %s", document_id, exc.message)
        _safe_fail(document_id, exc.message)
    except Exception as exc:
        log.exception("Ingestion of %s crashed", document_id)
        _safe_fail(document_id, f"Unexpected error ({exc.__class__.__name__})")


def _store_hash(document_id: str, digest: str) -> None:
    """Fill file_hash of a document created before duplicate detection existed (skipped if another row has it)."""
    try:
        db.fetch_one("UPDATE knowledge_documents SET file_hash = %s WHERE document_id = %s RETURNING document_id",
                     (digest, document_id))
    except psycopg.errors.UniqueViolation:
        log.warning("Document %s has the same file as an existing document; hash not stored", document_id)


def _safe_fail(document_id: str, message: str) -> None:
    try:
        _set_status(document_id, "failed", error_message=message[:300])
    except Exception:  # pragma: no cover
        log.error("Could not mark document %s as failed", document_id)


def submit_ingest(document_id: str):
    return _executor.submit(ingest_document, document_id)


def _duplicate(existing: dict) -> ApiError:
    hint = " It failed earlier: use the reingest endpoint (N6)." if existing["status"] == "failed" else ""
    return ApiError(409, "DUPLICATE_DOCUMENT", "This exact file is already in the knowledge base",
                    [f"existing document_id: {existing['document_id']} ({existing['title']}, status {existing['status']}).{hint}"])


def create_document(body: dict) -> dict:
    require(body, "file_url", "title", "language")
    check_enum(body["language"], ("ar", "en"), "language")
    year = body.get("year")
    if year is not None and (isinstance(year, bool) or not isinstance(year, int) or not 1900 <= year <= 2100):
        raise invalid_input("year has a wrong value", ["year must be a number between 1900 and 2100"])
    ext = file_extension(body.get("original_filename")) or file_extension(body["file_url"])
    if ext not in ALLOWED_DOC_EXT:
        raise ApiError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, DOCX or TXT files are supported")
    if not file_exists(body["file_url"]):
        raise not_found("FILE_NOT_FOUND", "file_url cannot be downloaded")
    # Duplicate detection: the same bytes must not be loaded twice (it would double every search result).
    try:
        digest = ingestion.file_sha256(read_bytes(body["file_url"]))
    except FileFetchError as exc:
        raise not_found("FILE_NOT_FOUND", f"file_url cannot be downloaded ({exc})")
    existing = db.fetch_one("SELECT document_id, title, status FROM knowledge_documents WHERE file_hash = %s", (digest,))
    if existing:
        raise _duplicate(existing)
    try:
        row = db.fetch_one(
            """INSERT INTO knowledge_documents (title, organization, year, topic, language, original_filename,
                                                file_url, status, uploaded_by, file_hash)
               VALUES (%s, %s, %s, %s, %s, %s, %s, 'uploaded', %s, %s) RETURNING document_id, status""",
            (body["title"], body.get("organization"), year, body.get("topic"), body["language"],
             body.get("original_filename"), body["file_url"], body.get("uploaded_by"), digest),
        )
    except psycopg.errors.UniqueViolation:  # two identical uploads at the same moment
        raise _duplicate(db.fetch_one("SELECT document_id, title, status FROM knowledge_documents WHERE file_hash = %s",
                                      (digest,)) or {"document_id": "?", "title": "?", "status": "?"})
    log_audit_safe(actor=body.get("uploaded_by") or "system", action="document_uploaded",
                   workflow_id="knowledge-documents-create", entity_type="knowledge_document",
                   entity_id=row["document_id"])
    submit_ingest(row["document_id"])
    return {"document_id": row["document_id"], "status": row["status"]}


# --------------------------------------------------------------------------- N3 / N4
def list_documents(body: dict) -> dict:
    check_enum(body.get("status"), DOC_STATUSES, "status", allow_none=True)
    limit = int_in_range(body.get("limit"), "limit", 1, 100, default=50)
    rows = db.fetch_all(
        """SELECT * FROM knowledge_documents
            WHERE (%s::text IS NULL OR status = %s) AND (%s::text IS NULL OR topic = %s)
            ORDER BY uploaded_at DESC, document_id DESC LIMIT %s""",
        (body.get("status"), body.get("status"), body.get("topic"), body.get("topic"), limit),
    )
    items = [document_out(r) for r in rows]
    return {"items": items, "total": len(items)}


def _get_doc(document_id: str) -> dict:
    row = db.fetch_one("SELECT * FROM knowledge_documents WHERE document_id = %s", (document_id,))
    if not row:
        raise not_found("DOCUMENT_NOT_FOUND", "Document not found")
    return row


def get_document(body: dict) -> dict:
    require(body, "document_id")
    return document_out(_get_doc(body["document_id"]))


# --------------------------------------------------------------------------- N5 / N6
def delete_document(body: dict) -> dict:
    require(body, "document_id")
    with db.transaction() as cur:
        cur.execute("SELECT document_id FROM knowledge_documents WHERE document_id = %s FOR UPDATE",
                    (body["document_id"],))
        if not cur.fetchone():
            raise not_found("DOCUMENT_NOT_FOUND", "Document not found")
        cur.execute("SELECT 1 FROM education_sources WHERE document_id = %s LIMIT 1", (body["document_id"],))
        if cur.fetchone():
            raise conflict("DOCUMENT_IN_USE", "Educational content still cites this document")
        # chunks (and their vectors) are removed by ON DELETE CASCADE
        cur.execute("DELETE FROM knowledge_documents WHERE document_id = %s", (body["document_id"],))
    log_audit_safe(actor="system", action="document_deleted", workflow_id="knowledge-documents-delete",
                   entity_type="knowledge_document", entity_id=body["document_id"])
    return {"document_id": body["document_id"], "deleted": True}


def reingest_document(body: dict) -> dict:
    require(body, "document_id")
    with db.transaction() as cur:
        cur.execute("SELECT document_id FROM knowledge_documents WHERE document_id = %s FOR UPDATE",
                    (body["document_id"],))
        if not cur.fetchone():
            raise not_found("DOCUMENT_NOT_FOUND", "Document not found")
        cur.execute("DELETE FROM knowledge_chunks WHERE document_id = %s", (body["document_id"],))
        cur.execute("""UPDATE knowledge_documents SET status = 'uploaded', chunk_count = 0, error_message = NULL
                       WHERE document_id = %s""", (body["document_id"],))
    log_audit_safe(actor="system", action="document_reingest", workflow_id="knowledge-documents-reingest",
                   entity_type="knowledge_document", entity_id=body["document_id"])
    submit_ingest(body["document_id"])
    return {"document_id": body["document_id"], "status": "uploaded"}


# --------------------------------------------------------------------------- addition: grounded answer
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
ANSWER_PROMPT_VERSION = "answer_v2"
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


def _chunk_ref(value) -> str:
    """'[chunk_000012]', ' chunk_000012 ' -> 'chunk_000012' (models sometimes copy the brackets)."""
    return str(value).strip().strip("[]()").strip()


def answer(body: dict) -> dict:
    """ADDITION (not in contract v0.1): retrieval + grounded answer for the doctor assistant.

    decline_reason tells why answerable is false: no_passages (nothing above RAG_MIN_SCORE),
    not_in_passages (the model found the passages do not answer it) or ai_unavailable (fallback).
    """
    params = _search_params(body)
    rows = retrieve(body["query"], workflow_id="knowledge-answer", **params)
    base = {"query": body["query"], "answerable": False, "answer": None, "message": NO_SOURCE_MESSAGE,
            "citations": [], "model": None, "prompt_version": ANSWER_PROMPT_VERSION, "decline_reason": "no_passages"}
    if not rows:
        return base
    passages = "\n\n".join(f"[{r['chunk_id']}] ({r['title']}, p.{r['page']}): {r['text']}" for r in rows)
    try:
        res = llm.generate(workflow_id="knowledge-answer", prompt_version=ANSWER_PROMPT_VERSION,
                           system_prompt=ANSWER_SYSTEM,
                           user_prompt=f"Language: {body['language']}\nQuestion: {body['query']}\n\nPassages:\n{passages}",
                           response_schema=ANSWER_SCHEMA, temperature=0.1)
    except ApiError as exc:
        if exc.status not in (502, 503):
            raise
        # Manual fallback: no generated answer, but the doctor gets the passages that were found to read directly.
        base.update(message="The AI service is unavailable. No answer was generated; read the cited passages directly.",
                    citations=[{"chunk_id": r["chunk_id"], "score": r["score"], "source": source_out(r), "text": r["text"]}
                               for r in rows], fallback=True, decline_reason="ai_unavailable")
        return base
    out = res["output"]
    base["model"] = res["model"]
    if not out.get("answerable") or not (out.get("answer") or "").strip():
        base["decline_reason"] = "not_in_passages"
        log.info("knowledge-answer declined by the model (passages from: %s)",
                 ", ".join(sorted({r["title"] for r in rows})))
        return base
    by_id = {r["chunk_id"]: r for r in rows}
    used = list({_chunk_ref(c): by_id[_chunk_ref(c)] for c in out.get("used_chunk_ids", [])
                 if _chunk_ref(c) in by_id}.values()) or rows
    base.update(answerable=True, answer=out["answer"].strip(), message=None, decline_reason=None,
                citations=[{"chunk_id": r["chunk_id"], "score": r["score"], "source": source_out(r)} for r in used])
    return base


# --------------------------------------------------------------------------- maintenance
def embed_missing_chunks() -> int:
    """Embed chunks that have no vector yet (e.g. the seeded demo chunk). Used by scripts/seed.py."""
    rows = db.fetch_all("SELECT chunk_id, text FROM knowledge_chunks WHERE embedding IS NULL ORDER BY chunk_id")
    if not rows:
        return 0
    vectors = embeddings.embed([r["text"] for r in rows], "passage", workflow_id="seed")
    with db.transaction() as cur:
        for r, vec in zip(rows, vectors):
            cur.execute("UPDATE knowledge_chunks SET embedding = %s::vector, embedding_model = %s WHERE chunk_id = %s",
                        (db.vector_literal(vec), settings.EMBEDDING_MODEL, r["chunk_id"]))
    return len(rows)
