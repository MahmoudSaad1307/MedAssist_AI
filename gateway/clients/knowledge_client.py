"""Retrieval adapter for the medical knowledge base (Nourhan's N1 contract).

Privacy rule: the query is a lab TEST NAME only. Never pass values, dates, names or patient ids.

Modes (env MEDASSIST_KNOWLEDGE_MODE):
  inprocess / auto (default) -> calls services.knowledge_service.search in-process.
  off                        -> raises 503 KNOWLEDGE_UNAVAILABLE.
"""
from __future__ import annotations

import os
from typing import Any, Awaitable, Callable, Dict, List, Optional

from fastapi.concurrency import run_in_threadpool

from core.errors import AppError

# N1 response shape: {answerable, results:[{chunk_id, text, score, source:{...}}]}
SearchOverride = Callable[[str, str, int], Awaitable[Dict[str, Any]]]
_override: Optional[SearchOverride] = None

MAX_QUERY_LENGTH = 500


def set_search_override(func: Optional[SearchOverride]) -> None:
    """Install a test double (tests only). Pass None to remove it."""
    global _override
    _override = func


def get_knowledge_mode() -> str:
    return os.getenv("MEDASSIST_KNOWLEDGE_MODE", "inprocess").strip().lower() or "inprocess"


def normalize_source(source: Any) -> Optional[Dict[str, Any]]:
    """Return a source in the exact frontend SourceSchema shape, or None if it is not usable.

    Required: document_id, title, organization, topic (non-empty strings) and an integer year.
    `page` and `url` are optional and normalised to None. A source that cannot be traced is dropped.
    """
    if not isinstance(source, dict):
        return None

    def text(key: str) -> Optional[str]:
        value = source.get(key)
        return value.strip() if isinstance(value, str) and value.strip() else None

    year = source.get("year")
    document_id, title, organization, topic = (text(k) for k in ("document_id", "title", "organization", "topic"))
    if not (document_id and title and organization and topic):
        return None
    if isinstance(year, bool) or not isinstance(year, int):
        return None
    page = source.get("page")
    if isinstance(page, bool) or not isinstance(page, int) or page < 1:
        page = None
    url = text("url")
    if url is not None and not url.lower().startswith(("http://", "https://")):
        url = None
    return {
        "document_id": document_id,
        "title": title,
        "organization": organization,
        "year": year,
        "page": page,
        "topic": topic,
        "url": url,
    }


def _normalize_results(raw: Any) -> List[Dict[str, Any]]:
    if not isinstance(raw, dict) or raw.get("answerable") is not True:
        return []
    results = raw.get("results")
    if not isinstance(results, list):
        return []
    clean: List[Dict[str, Any]] = []
    for item in results:
        if not isinstance(item, dict):
            continue
        chunk_id, text = item.get("chunk_id"), item.get("text")
        source = normalize_source(item.get("source"))
        if not (isinstance(chunk_id, str) and chunk_id.strip() and isinstance(text, str) and text.strip()):
            continue
        if source is None:
            continue  # a passage without a traceable source is never used
        clean.append({"chunk_id": chunk_id.strip(), "text": text.strip(), "source": source})
    return clean


async def search(test_name: str, language: str, top_k: int = 3) -> List[Dict[str, Any]]:
    """Passages about one lab test, each with a traceable source. Empty list = nothing answerable."""
    query = (test_name or "").strip()
    if not query or len(query) > MAX_QUERY_LENGTH:
        raise AppError(400, "INVALID_INPUT", "A valid test name is required for knowledge search")
    if language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")
    top_k = max(1, min(int(top_k), 10))

    if _override is not None:
        return _normalize_results(await _override(query, language, top_k))

    mode = get_knowledge_mode()
    if mode == "off":
        raise AppError(
            503,
            "KNOWLEDGE_UNAVAILABLE",
            "The medical knowledge source is disabled, so explanations cannot be generated.",
        )

    if mode in ("inprocess", "auto", "local", "postgres"):
        from services import knowledge_service as ks

        try:
            raw = await run_in_threadpool(
                ks.search,
                {"query": query, "language": language, "filters": {}, "top_k": top_k},
            )
            return _normalize_results(raw)
        except AppError as exc:
            if exc.status_code >= 500:
                raise AppError(
                    503,
                    "KNOWLEDGE_UNAVAILABLE",
                    "The medical knowledge service is temporarily unavailable.",
                ) from exc
            raise

    raise AppError(503, "KNOWLEDGE_UNAVAILABLE", "This knowledge retrieval mode is not supported.")
