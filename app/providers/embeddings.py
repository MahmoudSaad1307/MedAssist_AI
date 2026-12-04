"""Multilingual text embeddings from a hosted provider (contract 5.3).

Default: Jina AI `jina-embeddings-v3` (89 languages incl. Arabic + English, 1024 dims).
Alternatives (set EMBEDDING_PROVIDER in .env):
  cohere -> embed-multilingual-v3.0 (1024 dims)
  openai -> any OpenAI-compatible /embeddings endpoint (set EMBEDDING_BASE_URL, model, dim)

The SAME model must be used for storing and searching. The vector size (EMBEDDING_DIM)
is baked into the database column by scripts/migrate.py.
"""
from __future__ import annotations

import logging
from typing import Literal

import httpx

from app import metrics
from app.config import settings
from app.errors import ApiError, ai_unavailable
from app.providers import retry

log = logging.getLogger("medassist.embeddings")

Kind = Literal["query", "passage"]
MAX_TEXTS_PER_CALL = 64
MAX_CHARS_PER_TEXT = 3000  # chunks are at most CHUNK_SIZE_CHARS (2000) long


class EmbeddingProviderError(Exception):
    pass


def _post(url: str, payload: dict, headers: dict) -> dict:
    """POST with retries on rate limits (429), 5xx and timeouts/connection drops."""
    attempt = 0
    while True:
        try:
            with httpx.Client(timeout=settings.EMBEDDING_TIMEOUT_SECONDS) as client:
                r = client.post(url, json=payload, headers=headers)
        except httpx.TransportError as exc:
            if attempt >= settings.PROVIDER_MAX_RETRIES:
                raise
            attempt += 1
            retry.pause("Embeddings", attempt, exc.__class__.__name__)
            continue
        if r.status_code in retry.RETRYABLE_STATUS and attempt < settings.PROVIDER_MAX_RETRIES:
            attempt += 1
            retry.pause("Embeddings", attempt, f"HTTP {r.status_code}", {k.lower(): v for k, v in r.headers.items()})
            continue
        break
    if r.status_code >= 400:
        if r.status_code in (401, 403):
            log.error("Embedding provider rejected the key (HTTP %s). Check EMBEDDING_API_KEY.", r.status_code)
        else:
            log.error("Embedding provider HTTP %s: %s", r.status_code, r.text[:200])
        raise EmbeddingProviderError(f"HTTP {r.status_code}")
    return r.json()


def _embed_raw(texts: list[str], kind: Kind) -> list[list[float]]:
    """Raw provider call. Tests replace this function with a fake."""
    provider = settings.EMBEDDING_PROVIDER.lower().strip()
    auth = {"Authorization": f"Bearer {settings.EMBEDDING_API_KEY}", "Content-Type": "application/json"}
    if provider == "jina":
        data = _post("https://api.jina.ai/v1/embeddings", {
            "model": settings.EMBEDDING_MODEL,
            "task": "retrieval.query" if kind == "query" else "retrieval.passage",
            "dimensions": settings.EMBEDDING_DIM,
            "normalized": True,
            "input": texts,
        }, auth)
        rows = sorted(data["data"], key=lambda d: d.get("index", 0))
        return [row["embedding"] for row in rows]
    if provider == "cohere":
        data = _post("https://api.cohere.com/v2/embed", {
            "model": settings.EMBEDDING_MODEL,
            "texts": texts,
            "input_type": "search_query" if kind == "query" else "search_document",
            "embedding_types": ["float"],
        }, auth)
        return data["embeddings"]["float"]
    if provider == "openai":
        base = (settings.EMBEDDING_BASE_URL or "https://api.openai.com/v1").rstrip("/")
        payload = {"model": settings.EMBEDDING_MODEL, "input": texts}
        if settings.EMBEDDING_MODEL.startswith("text-embedding-3"):
            payload["dimensions"] = settings.EMBEDDING_DIM
        data = _post(f"{base}/embeddings", payload, auth)
        rows = sorted(data["data"], key=lambda d: d.get("index", 0))
        return [row["embedding"] for row in rows]
    raise EmbeddingProviderError(f"Unknown EMBEDDING_PROVIDER '{settings.EMBEDDING_PROVIDER}'")


def embed(texts: list[str], kind: Kind = "passage", *, workflow_id: str = "embed",
          actor: str = "system", audit: bool = True) -> list[list[float]]:
    """Embed texts in batches of 64. Raises ApiError 503 AI_UNAVAILABLE on any provider problem."""
    if not texts:
        return []
    if not settings.embeddings_configured:
        raise ai_unavailable("Embedding provider is not configured (set EMBEDDING_API_KEY in .env)")
    clean = [(t or " ")[:MAX_CHARS_PER_TEXT] for t in texts]
    vectors: list[list[float]] = []
    try:
        for i in range(0, len(clean), MAX_TEXTS_PER_CALL):
            batch = clean[i:i + MAX_TEXTS_PER_CALL]
            out = _embed_raw(batch, kind)
            if len(out) != len(batch):
                raise EmbeddingProviderError("wrong number of vectors returned")
            vectors.extend(out)
    except (EmbeddingProviderError, httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        log.error("Embedding failed: %s", exc)
        raise ApiError(503, "AI_UNAVAILABLE", "Embedding service is unavailable")

    dim = len(vectors[0])
    if dim != settings.EMBEDDING_DIM:
        log.error("Embedding size %d does not match EMBEDDING_DIM=%d. Fix .env (and re-run migrations "
                  "on an empty database) so both match.", dim, settings.EMBEDDING_DIM)
        raise ApiError(503, "AI_UNAVAILABLE", "Embedding size does not match the database")
    metrics.record_embedding(workflow_id, sum(len(t) for t in clean))
    if audit:
        from app.services.audit import log_audit_safe
        log_audit_safe(actor=actor, action="embedding_call", workflow_id=workflow_id,
                       model=settings.EMBEDDING_MODEL, prompt_version=None)
    return vectors
