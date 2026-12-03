"""In-memory performance and cost counters (Phase 4: "response time and cost per workflow").

Every LLM, embedding and TTS call adds to the counters of its workflow_id. Read them with
GET /api/metrics. Counters reset when the server restarts; for permanent records use the
audit log. Prices come from .env and are ESTIMATES: check the provider's price page.
"""
from __future__ import annotations

import threading
from collections import defaultdict

from app.config import settings

_lock = threading.Lock()
_data: dict[str, dict] = defaultdict(lambda: {
    "llm_calls": 0, "llm_ms": 0, "llm_max_ms": 0, "llm_input_tokens": 0, "llm_output_tokens": 0,
    "llm_failures": 0, "embedding_calls": 0, "embedding_chars": 0, "tts_calls": 0, "tts_chars": 0,
    "tts_failures": 0, "requests": 0, "request_ms": 0,
})


def record_llm(workflow_id: str, latency_ms: int, usage: dict | None, ok: bool = True) -> None:
    with _lock:
        d = _data[workflow_id]
        if not ok:
            d["llm_failures"] += 1
            return
        d["llm_calls"] += 1
        d["llm_ms"] += latency_ms
        d["llm_max_ms"] = max(d["llm_max_ms"], latency_ms)
        if usage:
            d["llm_input_tokens"] += int(usage.get("prompt_tokens") or 0)
            d["llm_output_tokens"] += int(usage.get("completion_tokens") or 0)


def record_embedding(workflow_id: str, chars: int) -> None:
    with _lock:
        d = _data[workflow_id]
        d["embedding_calls"] += 1
        d["embedding_chars"] += chars


def record_tts(workflow_id: str, chars: int, ok: bool = True) -> None:
    with _lock:
        d = _data[workflow_id]
        if ok:
            d["tts_calls"] += 1
            d["tts_chars"] += chars
        else:
            d["tts_failures"] += 1


def record_request(workflow_id: str, ms: float) -> None:
    with _lock:
        d = _data[workflow_id]
        d["requests"] += 1
        d["request_ms"] += ms


def _cost(d: dict) -> float:
    llm = (d["llm_input_tokens"] * settings.LLM_PRICE_INPUT_PER_M
           + d["llm_output_tokens"] * settings.LLM_PRICE_OUTPUT_PER_M) / 1_000_000
    emb = (d["embedding_chars"] / 4) * settings.EMBEDDING_PRICE_PER_M_TOKENS / 1_000_000  # ~4 chars per token
    tts = d["tts_chars"] * settings.TTS_PRICE_PER_M_CHARS / 1_000_000
    return llm + emb + tts


def snapshot() -> dict:
    with _lock:
        workflows = {}
        total = 0.0
        for wf, d in sorted(_data.items()):
            cost = _cost(d)
            total += cost
            workflows[wf] = {
                **d,
                "llm_avg_ms": round(d["llm_ms"] / d["llm_calls"]) if d["llm_calls"] else None,
                "request_avg_ms": round(d["request_ms"] / d["requests"]) if d["requests"] else None,
                "estimated_cost_usd": round(cost, 6),
                "estimated_cost_per_request_usd": round(cost / d["requests"], 6) if d["requests"] else None,
            }
        return {"workflows": workflows, "estimated_total_cost_usd": round(total, 6),
                "note": "Estimates from the prices in .env; counters reset on restart."}


def reset() -> None:
    with _lock:
        _data.clear()
