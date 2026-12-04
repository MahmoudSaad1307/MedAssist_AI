"""Checks the real HTTP request/response handling of each provider with a mock transport
(no network): payload shape, parsing, json_schema fallback and error mapping."""
from __future__ import annotations

import json

import httpx
import pytest

from app.config import settings
from app.errors import ApiError
from app.providers import embeddings, llm, stt, tts
from tests import fakes
from tests.conftest import REAL

REAL_CLIENT = httpx.Client


@pytest.fixture
def mock_http(monkeypatch):
    """Use the real provider functions, but route their HTTP calls to `state['handler']`."""
    state = {"handler": None}

    def factory(**kwargs):
        kwargs.pop("transport", None)
        return REAL_CLIENT(transport=httpx.MockTransport(lambda req: state["handler"](req)), **kwargs)

    monkeypatch.setattr(httpx, "Client", factory)
    monkeypatch.setattr(llm, "_chat_completion", REAL["chat"])
    monkeypatch.setattr(embeddings, "_embed_raw", REAL["embed"])
    monkeypatch.setattr(tts, "_tts_raw", REAL["tts"])
    monkeypatch.setattr(stt, "_transcribe_raw", REAL["stt"])
    monkeypatch.setattr("app.services.audit.log_audit_safe", lambda **kw: None)
    monkeypatch.setattr(settings, "GROQ_API_KEY", "gsk_test")
    monkeypatch.setattr(settings, "EMBEDDING_API_KEY", "jina_test")
    return state


SCHEMA = {"type": "object", "additionalProperties": False, "properties": {"ok": {"type": "boolean"}},
          "required": ["ok"]}


def test_groq_chat_payload_and_parse(mock_http):
    def handler(req):
        body = json.loads(req.content)
        assert req.url.path.endswith("/chat/completions")
        assert req.headers["Authorization"] == "Bearer gsk_test"
        assert body["model"] == settings.LLM_MODEL
        assert body["response_format"]["type"] == "json_schema"
        assert body["response_format"]["json_schema"]["strict"] is True
        if settings.LLM_MODEL.startswith("openai/gpt-oss"):
            assert body["reasoning_effort"] == settings.LLM_REASONING_EFFORT
        return httpx.Response(200, json={"model": "openai/gpt-oss-120b",
                                         "choices": [{"message": {"content": '{"ok": true}'}}]})

    mock_http["handler"] = handler
    res = llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u",
                       response_schema=SCHEMA)
    assert res["output"] == {"ok": True} and res["model"] == "openai/gpt-oss-120b"


def test_groq_json_schema_refused_falls_back(mock_http):
    seen = []

    def handler(req):
        body = json.loads(req.content)
        seen.append(body["response_format"]["type"])
        if body["response_format"]["type"] == "json_schema":
            return httpx.Response(400, json={"error": {"message": "json_schema not supported"}})
        return httpx.Response(200, json={"model": "m", "choices": [{"message": {"content": '{"ok": false}'}}]})

    mock_http["handler"] = handler
    res = llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u",
                       response_schema=SCHEMA)
    assert res["output"] == {"ok": False} and seen == ["json_schema", "json_object"]


@pytest.mark.parametrize("status", [401, 429, 500])
def test_groq_errors_map_to_503(mock_http, status):
    mock_http["handler"] = lambda req: httpx.Response(status, json={"error": "x"})
    with pytest.raises(ApiError) as e:
        llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u")
    assert e.value.status == 503 and e.value.code == "AI_UNAVAILABLE"


def test_groq_rate_limit_is_retried_then_succeeds(mock_http, monkeypatch):
    from app.providers import retry
    waits = []
    monkeypatch.setattr(retry, "sleep", waits.append)
    calls = {"n": 0}

    def handler(req):
        calls["n"] += 1
        if calls["n"] <= 2:
            return httpx.Response(429, headers={"retry-after": "3"}, json={"error": "rate limit"})
        return httpx.Response(200, json={"model": "m", "choices": [{"message": {"content": '{"ok": true}'}}]})

    mock_http["handler"] = handler
    res = llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u",
                       response_schema=SCHEMA)
    assert res["output"] == {"ok": True} and calls["n"] == 3
    assert waits == [3.25, 3.25]  # the provider's retry-after is honoured


def test_groq_retry_gives_up_and_never_retries_a_bad_key(mock_http, monkeypatch):
    calls = {"n": 0}

    def handler(req):
        calls["n"] += 1
        return httpx.Response(status["code"], json={"error": "x"})

    status = {"code": 429}
    mock_http["handler"] = handler
    with pytest.raises(ApiError) as e:
        llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u")
    assert e.value.status == 503 and calls["n"] == settings.PROVIDER_MAX_RETRIES + 1

    status["code"], calls["n"] = 401, 0
    with pytest.raises(ApiError):
        llm.generate(workflow_id="t", prompt_version="v", system_prompt="s", user_prompt="u")
    assert calls["n"] == 1


def test_retry_wait_reads_groq_reset_hints(monkeypatch):
    from app.providers import retry
    monkeypatch.setattr(settings, "PROVIDER_RETRY_MAX_WAIT_SECONDS", 20.0)
    assert retry.wait_seconds(1, {"x-ratelimit-reset-tokens": "7.66s"}) == pytest.approx(7.91)
    assert retry.wait_seconds(1, {"x-ratelimit-reset-requests": "1m30s"}) == 20.0  # capped
    assert retry.wait_seconds(1, {"retry-after": "250ms"}) == pytest.approx(0.5)
    assert [retry.wait_seconds(a) for a in (1, 2, 3)] == [1.0, 2.0, 4.0]


def test_jina_rate_limit_is_retried(mock_http, monkeypatch):
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "jina")
    calls = {"n": 0}

    def handler(req):
        calls["n"] += 1
        if calls["n"] == 1:
            return httpx.Response(429, json={"detail": "rate limit"})
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * settings.EMBEDDING_DIM}]})

    mock_http["handler"] = handler
    assert len(embeddings.embed(["q"], "query", audit=False)[0]) == settings.EMBEDDING_DIM and calls["n"] == 2


def test_jina_payload_and_dimension_check(mock_http, monkeypatch):
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "jina")

    def handler(req):
        body = json.loads(req.content)
        assert str(req.url) == "https://api.jina.ai/v1/embeddings"
        assert body["task"] == "retrieval.query" and body["dimensions"] == settings.EMBEDDING_DIM
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * settings.EMBEDDING_DIM}]})

    mock_http["handler"] = handler
    assert len(embeddings.embed(["q"], "query", audit=False)[0]) == settings.EMBEDDING_DIM

    mock_http["handler"] = lambda req: httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * 7}]})
    with pytest.raises(ApiError) as e:
        embeddings.embed(["q"], "query", audit=False)
    assert e.value.code == "AI_UNAVAILABLE"


def test_cohere_parsing(mock_http, monkeypatch):
    monkeypatch.setattr(settings, "EMBEDDING_PROVIDER", "cohere")

    def handler(req):
        assert json.loads(req.content)["input_type"] == "search_document"
        return httpx.Response(200, json={"embeddings": {"float": [[0.2] * settings.EMBEDDING_DIM] * 2}})

    mock_http["handler"] = handler
    assert len(embeddings.embed(["a", "b"], "passage", audit=False)) == 2


def test_groq_tts_and_stt(mock_http, monkeypatch, tmp_path):
    monkeypatch.setattr(settings, "STORAGE_DIR", str(tmp_path))
    monkeypatch.setattr(settings, "TTS_ENABLED", True)

    def handler(req):
        if req.url.path.endswith("/audio/speech"):
            body = json.loads(req.content)
            assert len(body["input"]) <= 200
            assert body["voice"] == settings.TTS_VOICE_AR and body["model"] == settings.TTS_MODEL_AR
            return httpx.Response(200, content=fakes.make_wav(0.2))
        assert req.url.path.endswith("/audio/transcriptions")
        return httpx.Response(200, json={"text": " hello ", "duration": 1.5})

    mock_http["handler"] = handler
    res = tts.synthesize("مرحبا " * 60, "ar")
    assert res["duration_seconds"] > 0.2 and res["audio_url"].endswith(".wav")
    local = "http://x/files/" + res["audio_url"].split("/files/")[1]
    assert stt.transcribe(local, "en") == {"transcript": "hello", "language": "en", "duration_seconds": 1.5}
