"""LLM access through Groq (OpenAI-compatible Chat Completions API), GPT-OSS models.

This is the Python version of the gateway's /api/llm service (contract 5.2):
  * one place for the model and the key
  * optional JSON schema -> the answer is parsed and validated, with ONE automatic retry
  * every call (success or failure) writes an audit record automatically

Errors raised (as ApiError):
  400 INPUT_TOO_LONG     prompt longer than LLM_MAX_INPUT_CHARS
  502 AI_INVALID_OUTPUT  answer was not valid JSON for the schema, even after a retry
  503 AI_UNAVAILABLE     no key, network problem, rate limit, provider error
"""
from __future__ import annotations

import json
import logging
import threading
import time
from typing import Any

import httpx
import jsonschema

from app import metrics
from app.config import settings
from app.errors import ApiError, ai_invalid_output, ai_unavailable
from app.providers import retry

log = logging.getLogger("medassist.llm")

SAFETY_RULES = (
    "Safety rules (always apply): use only the information given to you. Never invent facts, "
    "dates, names or numbers. Do not diagnose, do not prescribe, do not suggest treatment "
    "changes. If the information is not enough, say so in the requested format."
)


_usage = threading.local()  # token usage of the last real call in this thread (fakes leave it unset)


class ProviderHTTPError(Exception):
    def __init__(self, status: int, body: str, headers: dict | None = None):
        super().__init__(f"HTTP {status}")
        self.status = status
        self.body = body
        self.headers = headers or {}


def _chat_completion(messages: list[dict], response_format: dict | None, temperature: float,
                     workflow_id: str) -> tuple[str, str]:
    """Raw call to Groq. Returns (content, model). Tests replace this function."""
    payload: dict[str, Any] = {
        "model": settings.LLM_MODEL,
        "messages": messages,
        "temperature": temperature,
        "max_completion_tokens": settings.LLM_MAX_OUTPUT_TOKENS,
    }
    if settings.LLM_MODEL.startswith("openai/gpt-oss") and settings.LLM_REASONING_EFFORT:
        payload["reasoning_effort"] = settings.LLM_REASONING_EFFORT
    if response_format:
        payload["response_format"] = response_format
    headers = {"Authorization": f"Bearer {settings.GROQ_API_KEY}", "Content-Type": "application/json"}
    url = settings.GROQ_BASE_URL.rstrip("/") + "/chat/completions"
    with httpx.Client(timeout=settings.LLM_TIMEOUT_SECONDS) as client:
        r = client.post(url, json=payload, headers=headers)
    if r.status_code >= 400:
        raise ProviderHTTPError(r.status_code, r.text[:500], {k.lower(): v for k, v in r.headers.items()})
    data = r.json()
    _usage.last = data.get("usage")
    content = (data.get("choices") or [{}])[0].get("message", {}).get("content") or ""
    return content, data.get("model", settings.LLM_MODEL)


def _send(messages: list[dict], response_format: dict | None, temperature: float,
          workflow_id: str) -> tuple[str, str]:
    """_chat_completion with retries on rate limits (429), 5xx and timeouts/connection drops."""
    attempt = 0
    while True:
        try:
            return _chat_completion(messages, response_format, temperature, workflow_id)
        except ProviderHTTPError as exc:
            if exc.status not in retry.RETRYABLE_STATUS or attempt >= settings.PROVIDER_MAX_RETRIES:
                raise
            attempt += 1
            retry.pause(f"Groq {workflow_id}", attempt, f"HTTP {exc.status}", exc.headers)
        except (httpx.TimeoutException, httpx.TransportError) as exc:
            if attempt >= settings.PROVIDER_MAX_RETRIES:
                raise
            attempt += 1
            retry.pause(f"Groq {workflow_id}", attempt, exc.__class__.__name__)


def _strict_compatible(schema: dict) -> bool:
    """Groq strict mode needs every object to list all properties as required and forbid extras."""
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
    text = (text or "").strip()
    if text.startswith("```"):
        text = text.strip("`")
        if text.lower().startswith("json"):
            text = text[4:]
    try:
        return json.loads(text)
    except json.JSONDecodeError:
        start, end = text.find("{"), text.rfind("}")
        if start != -1 and end > start:
            return json.loads(text[start:end + 1])
        raise


def _audit(actor: str, action: str, workflow_id: str, model: str | None, prompt_version: str,
           entity_type: str | None, entity_id: str | None, patient_id: str | None) -> None:
    from app.services.audit import log_audit_safe  # local import avoids a cycle
    log_audit_safe(actor=actor, action=action, workflow_id=workflow_id, entity_type=entity_type,
                   entity_id=entity_id, model=model, prompt_version=prompt_version, patient_id=patient_id)


def _add_usage(total: dict) -> None:
    usage = getattr(_usage, "last", None) or {}
    total["prompt_tokens"] += int(usage.get("prompt_tokens") or 0)
    total["completion_tokens"] += int(usage.get("completion_tokens") or 0)


def generate(*, workflow_id: str, prompt_version: str, system_prompt: str, user_prompt: str,
             response_schema: dict | None = None, temperature: float = 0.2, actor: str = "system",
             entity_type: str | None = None, entity_id: str | None = None,
             patient_id: str | None = None, add_safety_rules: bool = True) -> dict:
    """Call the LLM. Returns {"output", "model", "prompt_version", "latency_ms"} (contract 5.2)."""
    if not settings.llm_configured:
        raise ai_unavailable("AI provider is not configured (set GROQ_API_KEY in .env)")
    if len(system_prompt) + len(user_prompt) > settings.LLM_MAX_INPUT_CHARS:
        raise ApiError(400, "INPUT_TOO_LONG", "Prompt is too long")

    system = system_prompt if not add_safety_rules else f"{system_prompt}\n\n{SAFETY_RULES}"
    response_format = None
    if response_schema is not None:
        system += ("\n\nReply with ONE JSON object only (no markdown, no extra text) that matches "
                   "this JSON schema:\n" + json.dumps(response_schema, ensure_ascii=False))
        response_format = {
            "type": "json_schema",
            "json_schema": {"name": "medassist_response", "schema": response_schema,
                            "strict": _strict_compatible(response_schema)},
        }
    messages = [{"role": "system", "content": system}, {"role": "user", "content": user_prompt}]

    started = time.perf_counter()
    _usage.last = None
    usage_total = {"prompt_tokens": 0, "completion_tokens": 0}
    model_used: str | None = settings.LLM_MODEL
    last_problem = "unknown"
    try:
        for attempt in (1, 2):  # one automatic retry on invalid output
            try:
                _usage.last = None
                content, model_used = _send(messages, response_format, temperature, workflow_id)
                _add_usage(usage_total)
            except ProviderHTTPError as exc:
                if exc.status == 400 and response_format and response_format["type"] == "json_schema":
                    # Model/endpoint refused json_schema -> fall back to plain JSON mode.
                    log.info("json_schema mode refused by provider, retrying with json_object mode")
                    response_format = {"type": "json_object"}
                    content, model_used = _send(messages, response_format, temperature, workflow_id)
                    _add_usage(usage_total)
                else:
                    raise
            if response_schema is None:
                if content.strip():
                    output: Any = content.strip()
                    break
                last_problem = "empty answer"
            else:
                try:
                    output = _extract_json(content)
                    jsonschema.validate(output, response_schema)
                    break
                except (json.JSONDecodeError, jsonschema.ValidationError) as exc:
                    last_problem = exc.__class__.__name__
                    log.warning("LLM output invalid for %s (attempt %d): %s", workflow_id, attempt, last_problem)
                    messages = messages + [
                        {"role": "assistant", "content": content[:4000]},
                        {"role": "user", "content": "That answer was not valid JSON for the schema. "
                                                    "Reply again with only the corrected JSON object."},
                    ]
        else:
            raise ai_invalid_output()
    except ProviderHTTPError as exc:
        metrics.record_llm(workflow_id, 0, None, ok=False)
        _audit(actor, "llm_call_failed", workflow_id, model_used, prompt_version, entity_type, entity_id, patient_id)
        if exc.status == 401:
            log.error("Groq rejected the API key (401). Check GROQ_API_KEY in .env.")
            raise ai_unavailable("AI provider rejected the API key")
        if exc.status == 429:
            log.warning("Groq rate limit reached (429).")
            raise ai_unavailable("AI provider rate limit reached, try again shortly")
        if exc.status == 404:
            log.error("Groq says model '%s' does not exist. Check LLM_MODEL in .env.", settings.LLM_MODEL)
        log.error("Groq error %s: %s", exc.status, exc.body[:200])
        raise ai_unavailable()
    except httpx.TimeoutException:
        metrics.record_llm(workflow_id, 0, None, ok=False)
        _audit(actor, "llm_call_failed", workflow_id, model_used, prompt_version, entity_type, entity_id, patient_id)
        raise ApiError(503, "AI_UNAVAILABLE", "AI provider timed out")
    except httpx.HTTPError as exc:
        metrics.record_llm(workflow_id, 0, None, ok=False)
        _audit(actor, "llm_call_failed", workflow_id, model_used, prompt_version, entity_type, entity_id, patient_id)
        log.error("Cannot reach Groq: %s", exc.__class__.__name__)
        raise ai_unavailable()
    except ApiError:
        metrics.record_llm(workflow_id, 0, None, ok=False)
        _audit(actor, "llm_call_failed", workflow_id, model_used, prompt_version, entity_type, entity_id, patient_id)
        raise

    latency_ms = int((time.perf_counter() - started) * 1000)
    metrics.record_llm(workflow_id, latency_ms, usage_total)
    _audit(actor, "llm_call", workflow_id, model_used, prompt_version, entity_type, entity_id, patient_id)
    log.info("LLM ok workflow=%s prompt=%s model=%s %dms", workflow_id, prompt_version, model_used, latency_ms)
    return {"output": output, "model": model_used, "prompt_version": prompt_version, "latency_ms": latency_ms}
