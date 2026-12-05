"""Hosted multilingual embeddings (1024-dim) and cloud LLM client for Medical Knowledge RAG.

Preserves gateway/clients/ollama_client.py (768-dim S3 /api/embed) untouched.
Uses gateway LLM conventions (LLM_API_KEY, LLM_BASE_URL, MODEL_NAME) with optional
GROQ_API_KEY / LLM_MODEL fallbacks, and audits every call via StoreRepository.write_audit.
"""
from __future__ import annotations

import json
import logging
import os
import re
import time
from typing import Any, Dict, List, Literal, Mapping, Optional, Tuple

import httpx
import jsonschema

from core.errors import AppError
from repositories.store import StoreRepository

log = logging.getLogger("medassist.knowledge.providers")

Kind = Literal["query", "passage"]
MAX_TEXTS_PER_CALL = 64
MAX_CHARS_PER_TEXT = 3000
RETRYABLE_STATUS = frozenset({429, 500, 502, 503, 504})

DEFAULT_LLM_BASE_URL = "https://api.groq.com/openai/v1"
DEFAULT_LLM_MODEL = "openai/gpt-oss-120b"
DEFAULT_EMBED_PROVIDER = "jina"
DEFAULT_EMBED_MODEL = "jina-embeddings-v3"
DEFAULT_EMBED_DIM = 1024

KNOWLEDGE_SAFETY_RULES = (
    "Safety rules (always apply): use only the information given to you. Never invent facts, "
    "dates, names or numbers. Do not diagnose, do not prescribe, do not suggest treatment "
    "changes. If the information is not enough, say so in the requested format."
)

# Tests can monkeypatch this to a no-op so retries do not sleep.
sleep = time.sleep


def _env_int(name: str, default: int) -> int:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return int(raw)
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.getenv(name, "").strip()
    if not raw:
        return default
    try:
        return float(raw)
    except ValueError:
        return default


def get_embedding_config() -> Dict[str, Any]:
    return {
        "provider": (os.getenv("EMBEDDING_PROVIDER", DEFAULT_EMBED_PROVIDER) or DEFAULT_EMBED_PROVIDER).strip().lower(),
        "api_key": os.getenv("EMBEDDING_API_KEY", "").strip(),
        "model": (os.getenv("EMBEDDING_MODEL", DEFAULT_EMBED_MODEL) or DEFAULT_EMBED_MODEL).strip(),
        "dim": _env_int("EMBEDDING_DIM", DEFAULT_EMBED_DIM),
        "base_url": os.getenv("EMBEDDING_BASE_URL", "").strip(),
        "timeout": _env_float("EMBEDDING_TIMEOUT_SECONDS", 60.0),
    }


def get_llm_config() -> Dict[str, Any]:
    api_key = os.getenv("LLM_API_KEY", "").strip() or os.getenv("GROQ_API_KEY", "").strip()
    base_url = (
        os.getenv("LLM_BASE_URL", "").strip()
        or os.getenv("GROQ_BASE_URL", "").strip()
        or DEFAULT_LLM_BASE_URL
    ).rstrip("/")
    model = (
        os.getenv("MODEL_NAME", "").strip()
        or os.getenv("LLM_MODEL", "").strip()
        or DEFAULT_LLM_MODEL
    )
    return {
        "api_key": api_key,
        "base_url": base_url,
        "model": model,
        "reasoning_effort": os.getenv("LLM_REASONING_EFFORT", "low").strip(),
        "timeout": _env_float("LLM_TIMEOUT_SECONDS", 60.0),
        "max_input_chars": _env_int("LLM_MAX_INPUT_CHARS", 24000),
        "max_output_tokens": _env_int("LLM_MAX_OUTPUT_TOKENS", 4096),
    }


def _max_retries() -> int:
    return max(0, _env_int("PROVIDER_MAX_RETRIES", 3))


def _retry_max_wait() -> float:
    return max(0.0, _env_float("PROVIDER_RETRY_MAX_WAIT_SECONDS", 20.0))


def _parse_seconds(value: Optional[str]) -> Optional[float]:
    if not value:
        return None
    v = value.strip().lower()
    try:
        return float(v)
    except ValueError:
        pass
    total, num, i = 0.0, "", 0
    try:
        while i < len(v):
            ch = v[i]
            if ch.isdigit() or ch == ".":
                num += ch
            elif v.startswith("ms", i):
                total += float(num) / 1000.0
                num = ""
                i += 1
            elif ch in "hms":
                total += float(num) * {"h": 3600.0, "m": 60.0, "s": 1.0}[ch]
                num = ""
            else:
                return None
            i += 1
    except ValueError:
        return None
    return total if not num else None


def retry_wait_seconds(attempt: int, headers: Optional[Mapping[str, str]] = None) -> float:
    hint: Optional[float] = None
    if headers:
        for name in ("retry-after", "x-ratelimit-reset-tokens", "x-ratelimit-reset-requests"):
            hint = _parse_seconds(headers.get(name))
            if hint is not None:
                break
    wait = (hint + 0.25) if hint is not None else float(2 ** (attempt - 1))
    return max(0.0, min(wait, _retry_max_wait()))


def _pause(what: str, attempt: int, reason: str, headers: Optional[Mapping[str, str]] = None) -> None:
    secs = retry_wait_seconds(attempt, headers)
    log.warning("%s: %s, retry %d/%d in %.1fs", what, reason, attempt, _max_retries(), secs)
    sleep(secs)


def _audit_safe(
    *,
    actor: str,
    action: str,
    workflow_id: str,
    model: Optional[str] = None,
    prompt_version: Optional[str] = None,
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
) -> None:
    try:
        StoreRepository.write_audit(
            actor=actor or "system",
            action=action,
            workflow_id=workflow_id,
            entity_type=entity_type,
            entity_id=entity_id,
            model=model,
            prompt_version=prompt_version,
        )
    except Exception as exc:
        log.error("AUDIT WRITE FAILED (action=%s): %s", action, exc.__class__.__name__)


# ── Embeddings (1024-dim multilingual for Knowledge RAG) ─────────────────────


class EmbeddingProviderError(Exception):
    def __init__(self, message: str, status: Optional[int] = None):
        super().__init__(message)
        self.status = status


def _post_embeddings(url: str, payload: Dict[str, Any], headers: Dict[str, str], timeout: float) -> Dict[str, Any]:
    attempt = 0
    max_retries = _max_retries()
    while True:
        try:
            with httpx.Client(timeout=timeout) as client:
                resp = client.post(url, json=payload, headers=headers)
        except httpx.TransportError as exc:
            if attempt >= max_retries:
                raise
            attempt += 1
            _pause("Embeddings", attempt, exc.__class__.__name__)
            continue
        if resp.status_code in RETRYABLE_STATUS and attempt < max_retries:
            attempt += 1
            _pause("Embeddings", attempt, f"HTTP {resp.status_code}", {k.lower(): v for k, v in resp.headers.items()})
            continue
        break
    if resp.status_code >= 400:
        if resp.status_code in (401, 403):
            log.error("Embedding provider rejected key (HTTP %s); check EMBEDDING_API_KEY", resp.status_code)
            raise EmbeddingProviderError(
                f"Embedding provider rejected the API key (HTTP {resp.status_code}; check EMBEDDING_API_KEY)",
                status=resp.status_code,
            )
        if resp.status_code == 429:
            log.error("Embedding provider rate limit/quota exceeded (HTTP 429): %s", resp.text[:200])
            raise EmbeddingProviderError(
                "Embedding provider rate limit or quota exceeded (HTTP 429); try again shortly",
                status=429,
            )
        log.error("Embedding provider HTTP %s: %s", resp.status_code, resp.text[:200])
        raise EmbeddingProviderError(f"Embedding provider returned HTTP {resp.status_code}", status=resp.status_code)
    return resp.json()


def _embed_raw(texts: List[str], kind: Kind) -> List[List[float]]:
    """Raw provider call. Tests replace this function with a deterministic fake."""
    cfg = get_embedding_config()
    provider = cfg["provider"]
    auth = {"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"}

    if provider == "jina":
        data = _post_embeddings(
            "https://api.jina.ai/v1/embeddings",
            {
                "model": cfg["model"],
                "task": "retrieval.query" if kind == "query" else "retrieval.passage",
                "dimensions": cfg["dim"],
                "normalized": True,
                "input": texts,
            },
            auth,
            cfg["timeout"],
        )
        rows = sorted(data["data"], key=lambda d: d.get("index", 0))
        return [row["embedding"] for row in rows]

    if provider == "cohere":
        data = _post_embeddings(
            "https://api.cohere.com/v2/embed",
            {
                "model": cfg["model"],
                "texts": texts,
                "input_type": "search_query" if kind == "query" else "search_document",
                "embedding_types": ["float"],
            },
            auth,
            cfg["timeout"],
        )
        return data["embeddings"]["float"]

    if provider == "openai":
        base = (cfg["base_url"] or "https://api.openai.com/v1").rstrip("/")
        payload: Dict[str, Any] = {"model": cfg["model"], "input": texts}
        if cfg["model"].startswith("text-embedding-3"):
            payload["dimensions"] = cfg["dim"]
        data = _post_embeddings(f"{base}/embeddings", payload, auth, cfg["timeout"])
        rows = sorted(data["data"], key=lambda d: d.get("index", 0))
        return [row["embedding"] for row in rows]

    raise EmbeddingProviderError(f"Unknown EMBEDDING_PROVIDER '{provider}'")


def embed_knowledge_texts(
    texts: List[str],
    kind: Kind = "passage",
    *,
    workflow_id: str = "knowledge-search",
    actor: str = "system",
    audit: bool = True,
) -> List[List[float]]:
    """Embed texts for Medical Knowledge RAG in batches of 64. Verifies EMBEDDING_DIM."""
    if not texts:
        return []
    cfg = get_embedding_config()
    if not cfg["api_key"]:
        raise AppError(503, "AI_UNAVAILABLE", "Embedding provider is not configured (set EMBEDDING_API_KEY)")

    clean = [(t or " ")[:MAX_CHARS_PER_TEXT] for t in texts]
    vectors: List[List[float]] = []
    try:
        for i in range(0, len(clean), MAX_TEXTS_PER_CALL):
            batch = clean[i : i + MAX_TEXTS_PER_CALL]
            out = _embed_raw(batch, kind)
            if len(out) != len(batch):
                raise EmbeddingProviderError("wrong number of vectors returned")
            vectors.extend(out)
    except EmbeddingProviderError as exc:
        log.error("Knowledge embedding failed: %s", exc)
        raise AppError(503, "AI_UNAVAILABLE", str(exc)) from exc
    except httpx.TimeoutException as exc:
        log.error("Knowledge embedding timed out: %s", exc)
        raise AppError(503, "AI_UNAVAILABLE", "Embedding provider timed out") from exc
    except (httpx.HTTPError, KeyError, TypeError, ValueError) as exc:
        log.error("Knowledge embedding failed: %s", exc)
        raise AppError(503, "AI_UNAVAILABLE", "Embedding service is unavailable") from exc

    if not vectors or len(vectors[0]) != cfg["dim"]:
        actual_dim = len(vectors[0]) if vectors else 0
        log.error(
            "Embedding dimension %d does not match EMBEDDING_DIM=%d",
            actual_dim,
            cfg["dim"],
        )
        raise AppError(503, "AI_UNAVAILABLE", "Embedding vector dimension does not match database configuration")

    if audit:
        _audit_safe(
            actor=actor,
            action="embedding_call",
            workflow_id=workflow_id,
            model=cfg["model"],
        )
    return vectors


# ── Knowledge Cloud LLM (strict grounding, no synthetic fallback) ────────────


class ProviderHTTPError(Exception):
    def __init__(self, status: int, body: str, headers: Optional[Dict[str, str]] = None):
        super().__init__(f"HTTP {status}")
        self.status = status
        self.body = body
        self.headers = headers or {}


def _chat_completion(
    messages: List[Dict[str, str]],
    response_format: Optional[Dict[str, Any]],
    temperature: float,
    workflow_id: str,
) -> Tuple[str, str]:
    """Raw OpenAI-compatible /chat/completions call. Tests replace this function."""
    cfg = get_llm_config()
    payload: Dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "temperature": temperature,
        "max_completion_tokens": cfg["max_output_tokens"],
    }
    if cfg["model"].startswith("openai/gpt-oss") and cfg["reasoning_effort"]:
        payload["reasoning_effort"] = cfg["reasoning_effort"]
    if response_format:
        payload["response_format"] = response_format
    headers = {"Authorization": f"Bearer {cfg['api_key']}", "Content-Type": "application/json"}
    url = f"{cfg['base_url']}/chat/completions"
    with httpx.Client(timeout=cfg["timeout"]) as client:
        resp = client.post(url, json=payload, headers=headers)
    if resp.status_code >= 400:
        raise ProviderHTTPError(
            resp.status_code,
            resp.text[:500],
            {k.lower(): v for k, v in resp.headers.items()},
        )
    data = resp.json()
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    return content, data.get("model", cfg["model"])


def _send_llm(
    messages: List[Dict[str, str]],
    response_format: Optional[Dict[str, Any]],
    temperature: float,
    workflow_id: str,
) -> Tuple[str, str]:
    attempt = 0
    max_retries = _max_retries()
    while True:
        try:
            return _chat_completion(messages, response_format, temperature, workflow_id)
        except ProviderHTTPError as exc:
            if exc.status not in RETRYABLE_STATUS or attempt >= max_retries:
                raise
            attempt += 1
            _pause(f"LLM {workflow_id}", attempt, f"HTTP {exc.status}", exc.headers)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            if attempt >= max_retries:
                raise
            attempt += 1
            _pause(f"LLM {workflow_id}", attempt, exc.__class__.__name__)


def _strict_compatible(schema: Dict[str, Any]) -> bool:
    if not isinstance(schema, dict):
        return False
    if schema.get("type") == "object" or "properties" in schema:
        props = schema.get("properties", {})
        if schema.get("additionalProperties", True) is not False:
            return False
        if set(schema.get("required", [])) != set(props):
            return False
        return all(_strict_compatible(p) for p in props.values())
    items = schema.get("items")
    if isinstance(items, dict):
        return _strict_compatible(items)
    return True


def _extract_json(text: str) -> Any:
    cleaned = (text or "").strip()
    if cleaned.startswith("```"):
        cleaned = re.sub(r"^```(?:json)?\s*\n?", "", cleaned, flags=re.IGNORECASE)
        cleaned = re.sub(r"\n?```$", "", cleaned).strip()
    try:
        return json.loads(cleaned)
    except json.JSONDecodeError:
        start, end = cleaned.find("{"), cleaned.rfind("}")
        if start != -1 and end > start:
            return json.loads(cleaned[start : end + 1])
        raise


def generate_knowledge_llm(
    *,
    workflow_id: str,
    prompt_version: str,
    system_prompt: str,
    user_prompt: str,
    response_schema: Optional[Dict[str, Any]] = None,
    temperature: float = 0.2,
    actor: str = "system",
    entity_type: Optional[str] = None,
    entity_id: Optional[str] = None,
    add_safety_rules: bool = True,
) -> Dict[str, Any]:
    """Call cloud LLM for Knowledge/Education with strict schema validation and zero fake fallback."""
    cfg = get_llm_config()
    if not cfg["api_key"]:
        raise AppError(503, "AI_UNAVAILABLE", "AI provider is not configured (set LLM_API_KEY)")
    if len(system_prompt) + len(user_prompt) > cfg["max_input_chars"]:
        raise AppError(400, "INPUT_TOO_LONG", "Prompt is too long")

    system = system_prompt if not add_safety_rules else f"{system_prompt}\n\n{KNOWLEDGE_SAFETY_RULES}"
    response_format: Optional[Dict[str, Any]] = None
    if response_schema is not None:
        system += (
            "\n\nReply with ONE JSON object only (no markdown, no extra text) that matches "
            "this JSON schema:\n" + json.dumps(response_schema, ensure_ascii=False)
        )
        response_format = {
            "type": "json_schema",
            "json_schema": {
                "name": "medassist_response",
                "schema": response_schema,
                "strict": _strict_compatible(response_schema),
            },
        }
    messages: List[Dict[str, str]] = [
        {"role": "system", "content": system},
        {"role": "user", "content": user_prompt},
    ]

    started = time.perf_counter()
    model_used = cfg["model"]
    output: Any = None
    try:
        for attempt in (1, 2):
            try:
                content, model_used = _send_llm(messages, response_format, temperature, workflow_id)
            except ProviderHTTPError as exc:
                if exc.status == 400 and response_format and response_format["type"] == "json_schema":
                    response_format = {"type": "json_object"}
                    content, model_used = _send_llm(messages, response_format, temperature, workflow_id)
                else:
                    raise

            if response_schema is None:
                if content.strip():
                    output = content.strip()
                    break
            else:
                try:
                    output = _extract_json(content)
                    jsonschema.validate(instance=output, schema=response_schema)
                    break
                except (json.JSONDecodeError, jsonschema.ValidationError) as exc:
                    log.warning("Knowledge LLM invalid output for %s (attempt %d): %s", workflow_id, attempt, exc.__class__.__name__)
                    messages = messages + [
                        {"role": "assistant", "content": content[:4000]},
                        {
                            "role": "user",
                            "content": "That answer was not valid JSON for the schema. Reply again with only the corrected JSON object.",
                        },
                    ]
        else:
            raise AppError(502, "AI_INVALID_OUTPUT", "AI answer did not match the required format")
    except ProviderHTTPError as exc:
        _audit_safe(
            actor=actor,
            action="llm_call_failed",
            workflow_id=workflow_id,
            model=model_used,
            prompt_version=prompt_version,
            entity_type=entity_type,
            entity_id=entity_id,
        )
        if exc.status in (401, 403):
            raise AppError(503, "AI_UNAVAILABLE", "AI provider rejected the API key (check LLM_API_KEY)") from exc
        if exc.status == 429:
            raise AppError(503, "AI_UNAVAILABLE", "AI provider rate limit or quota exceeded (HTTP 429), try again shortly") from exc
        raise AppError(503, "AI_UNAVAILABLE", f"AI provider returned HTTP {exc.status}") from exc
    except httpx.TimeoutException as exc:
        _audit_safe(
            actor=actor,
            action="llm_call_failed",
            workflow_id=workflow_id,
            model=model_used,
            prompt_version=prompt_version,
            entity_type=entity_type,
            entity_id=entity_id,
        )
        raise AppError(503, "AI_UNAVAILABLE", "AI provider timed out") from exc
    except httpx.HTTPError as exc:
        _audit_safe(
            actor=actor,
            action="llm_call_failed",
            workflow_id=workflow_id,
            model=model_used,
            prompt_version=prompt_version,
            entity_type=entity_type,
            entity_id=entity_id,
        )
        raise AppError(503, "AI_UNAVAILABLE", "AI service is unavailable") from exc
    except AppError:
        _audit_safe(
            actor=actor,
            action="llm_call_failed",
            workflow_id=workflow_id,
            model=model_used,
            prompt_version=prompt_version,
            entity_type=entity_type,
            entity_id=entity_id,
        )
        raise

    latency_ms = max(1, int((time.perf_counter() - started) * 1000))
    _audit_safe(
        actor=actor,
        action="llm_call",
        workflow_id=workflow_id,
        model=model_used,
        prompt_version=prompt_version,
        entity_type=entity_type,
        entity_id=entity_id,
    )
    return {
        "output": output,
        "model": model_used,
        "prompt_version": prompt_version,
        "latency_ms": latency_ms,
    }
