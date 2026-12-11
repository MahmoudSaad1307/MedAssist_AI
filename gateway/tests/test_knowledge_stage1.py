"""Phase 2 Stage 1 tests: Knowledge providers, ingestion, safety, and RAG service."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import threading
import time

import httpx
import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"

from clients import knowledge_providers as kp  # noqa: E402
from clients import storage_client  # noqa: E402
from core.errors import AppError  # noqa: E402
from repositories import store  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services import knowledge_ingestion as ingestion  # noqa: E402
from services import knowledge_safety as safety  # noqa: E402
from services import knowledge_service as ks  # noqa: E402

_TOKEN = re.compile(r"\w+", re.UNICODE)
REAL_HTTPX_CLIENT = httpx.Client
_REAL_EMBED_RAW = kp._embed_raw


def _fake_embed_raw(texts, kind):
    dim = kp.get_embedding_config()["dim"]
    out = []
    for text in texts:
        vec = [0.0] * dim
        for tok in _TOKEN.findall(text.lower()):
            h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
            vec[h % dim] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        out.append([v / norm for v in vec])
    return out


def _wait_for(fn, timeout=5.0, interval=0.05):
    end = time.time() + timeout
    while time.time() < end:
        val = fn()
        if val:
            return val
        time.sleep(interval)
    raise AssertionError("timed out waiting for background ingestion")


@pytest.fixture(autouse=True)
def clean_stage1(monkeypatch):
    reset_memory_store()
    ks.reset_knowledge_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "jina")
    monkeypatch.setenv("EMBEDDING_API_KEY", "jina-test-key")
    monkeypatch.setenv("EMBEDDING_MODEL", "jina-embeddings-v3")
    monkeypatch.setenv("EMBEDDING_DIM", "1024")
    monkeypatch.setenv("LLM_API_KEY", "llm-test-key")
    monkeypatch.setenv("RAG_MIN_SCORE", "0.15")
    monkeypatch.setattr(kp, "sleep", lambda _s: None)
    monkeypatch.setattr(kp, "_embed_raw", _fake_embed_raw)


# ── Ingestion & Safety Unit Tests ────────────────────────────────────────────


def test_ingestion_txt_arabic_and_chunking():
    pages = ingestion.extract_pages("مرحبا بالعالم".encode("utf-8"), ".txt")
    assert pages == [(None, "مرحبا بالعالم")]

    with pytest.raises(ingestion.ExtractionError):
        ingestion.extract_pages(b"abc", ".exe")

    long_text = ("Sentence one about HbA1c. " * 100).strip()
    chunks = ingestion.chunk_text(long_text, size=300, overlap=40)
    assert len(chunks) > 3
    assert all(len(c) <= 300 for c in chunks)

    cleaned = ingestion.clean_text("treat-\nment of dia\ufb01betes")
    assert "treatment" in cleaned and "fi" in cleaned


def test_safety_screen_blocks_dosing_diagnosis_and_flags_unsupported_numbers():
    en_flags = safety.screen(
        {
            "title": "Diabetes",
            "text": "You have diabetes. Take 500 mg twice daily. HbA1c target is 42.",
            "caption": "Chart",
            "audio_transcript": "Take 500 mg twice daily.",
        },
        "en",
        ["HbA1c reflects average blood sugar over 2 to 3 months."],
    )
    types = {f["type"] for f in en_flags}
    assert safety.has_blocking(en_flags)
    assert "dosing" in types
    assert "diagnosis" in types
    assert "unsupported_number" in types

    ar_flags = safety.screen_blocking("أنت مصاب بالسكري. تناول 500 ملغ يومياً.", "ar")
    assert {f["type"] for f in ar_flags} >= {"diagnosis", "dosing"}


# ── Provider HTTP Tests (Jina 1024-dim + Cloud LLM + Audit) ──────────────────


def test_jina_http_payload_dimension_guard_and_retry(monkeypatch):
    monkeypatch.setattr(kp, "_embed_raw", _REAL_EMBED_RAW)
    calls = {"n": 0}

    def handler(req: httpx.Request) -> httpx.Response:
        calls["n"] += 1
        body = json.loads(req.content)
        assert str(req.url) == "https://api.jina.ai/v1/embeddings"
        assert body["task"] == "retrieval.query"
        assert body["dimensions"] == 1024
        if calls["n"] == 1:
            return httpx.Response(429, headers={"retry-after": "1"}, json={"detail": "rate limit"})
        return httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * 1024}]})

    monkeypatch.setattr(
        httpx,
        "Client",
        lambda **kw: REAL_HTTPX_CLIENT(transport=httpx.MockTransport(handler), **{k: v for k, v in kw.items() if k != "transport"}),
    )
    vecs = kp.embed_knowledge_texts(["What is HbA1c?"], "query", workflow_id="knowledge-search")
    assert calls["n"] == 2
    assert len(vecs) == 1 and len(vecs[0]) == 1024
    assert any(a["action"] == "embedding_call" for a in store._MEM_STORE["audit_log"])

    # Wrong dimension returned by provider -> 503 AI_UNAVAILABLE
    monkeypatch.setattr(
        httpx,
        "Client",
        lambda **kw: REAL_HTTPX_CLIENT(
            transport=httpx.MockTransport(lambda _r: httpx.Response(200, json={"data": [{"index": 0, "embedding": [0.1] * 768}]})),
            **{k: v for k, v in kw.items() if k != "transport"},
        ),
    )
    with pytest.raises(AppError) as exc:
        kp.embed_knowledge_texts(["query"], "query", audit=False)
    assert exc.value.status_code == 503 and exc.value.code == "AI_UNAVAILABLE"


def test_knowledge_llm_prefers_llm_api_key_with_groq_fallback_and_schema_retry(monkeypatch):
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.setenv("GROQ_API_KEY", "gsk_fallback_only")
    monkeypatch.setenv("LLM_MODEL", "openai/gpt-oss-120b")

    seen_auth = []
    seen_formats = []

    def fake_client(**kw):
        kw.pop("transport", None)

        def handler(req: httpx.Request) -> httpx.Response:
            seen_auth.append(req.headers.get("Authorization"))
            body = json.loads(req.content)
            seen_formats.append(body["response_format"]["type"])
            if len(seen_formats) == 1:
                return httpx.Response(400, json={"error": "json_schema unsupported"})
            return httpx.Response(200, json={"model": body["model"], "choices": [{"message": {"content": '{"ok": true}'}}]})

        return REAL_HTTPX_CLIENT(transport=httpx.MockTransport(handler), **kw)

    monkeypatch.setattr(httpx, "Client", fake_client)
    res = kp.generate_knowledge_llm(
        workflow_id="knowledge-answer",
        prompt_version="answer_v2",
        system_prompt="Return JSON.",
        user_prompt="Question?",
        response_schema={"type": "object", "additionalProperties": False, "properties": {"ok": {"type": "boolean"}}, "required": ["ok"]},
    )
    assert res["output"] == {"ok": True}
    assert seen_auth == ["Bearer gsk_fallback_only", "Bearer gsk_fallback_only"]
    assert seen_formats == ["json_schema", "json_object"]
    assert any(a["action"] == "llm_call" for a in store._MEM_STORE["audit_log"])


# ── Knowledge Service N1–N6 + X1 Tests ───────────────────────────────────────


def _upload_txt(name: str, text: str) -> str:
    import asyncio
    uploaded = asyncio.run(storage_client.upload_object(f"knowledge/uploads/{name}", text.encode("utf-8"), "text/plain"))
    return uploaded["public_url"]


def test_n2_ingest_n1_search_duplicate_and_reingest_after_failure(monkeypatch, tmp_path):
    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))

    # 1. Fail first ingestion to verify visible error + N6 retryability
    def fail_embed(_texts, _kind):
        raise kp.EmbeddingProviderError("provider down")

    monkeypatch.setattr(kp, "_embed_raw", fail_embed)
    url = _upload_txt("hba1c.txt", "HbA1c measures average blood glucose over two to three months.")
    created = ks.create_document(
        {
            "file_url": url,
            "original_filename": "hba1c.txt",
            "title": "HbA1c Guide",
            "organization": "WHO",
            "year": 2024,
            "topic": "diabetes",
            "language": "en",
            "uploaded_by": "usr_adm_001",
        }
    )
    assert created["status"] == "uploaded"
    doc_id = created["document_id"]

    failed_doc = _wait_for(lambda: d if (d := ks.get_document({"document_id": doc_id}))["status"] == "failed" else None)
    assert failed_doc["error_message"]

    # Duplicate upload of same bytes -> 409 DUPLICATE_DOCUMENT
    with pytest.raises(AppError) as dup_exc:
        ks.create_document(
            {
                "file_url": url,
                "original_filename": "hba1c_copy.txt",
                "title": "Duplicate",
                "language": "en",
            }
        )
    assert dup_exc.value.status_code == 409 and dup_exc.value.code == "DUPLICATE_DOCUMENT"

    # 2. Restore embeddings and retry via N6 reingest
    monkeypatch.setattr(kp, "_embed_raw", _fake_embed_raw)
    reing = ks.reingest_document({"document_id": doc_id})
    assert reing["status"] == "uploaded"
    stored_doc = _wait_for(lambda: d if (d := ks.get_document({"document_id": doc_id}))["status"] == "stored" else None)
    assert stored_doc["chunk_count"] >= 1

    # 3. N1 search finds passage; off-topic declines
    hit = ks.search({"query": "What does HbA1c measure?", "language": "en", "filters": {"organization": None, "topic": None, "year_from": None}, "top_k": 5})
    assert hit["answerable"] is True and hit["total"] >= 1
    assert hit["results"][0]["source"]["document_id"] == doc_id

    miss = ks.search({"query": "quantum black hole astrophysics", "language": "en", "filters": {}, "top_k": 5})
    assert miss["answerable"] is False and miss["results"] == []

    # 4. N5 delete blocked when cited in education_sources, then succeeds when uncited
    ks._KNOWLEDGE_MEM_STORE["education_sources"].append({"document_id": doc_id})
    with pytest.raises(AppError) as in_use:
        ks.delete_document({"document_id": doc_id})
    assert in_use.value.status_code == 409 and in_use.value.code == "DOCUMENT_IN_USE"

    ks._KNOWLEDGE_MEM_STORE["education_sources"].clear()
    deleted = ks.delete_document({"document_id": doc_id})
    assert deleted == {"document_id": doc_id, "deleted": True}


def test_x1_grounded_answer_and_ai_unavailable_fallback(monkeypatch, tmp_path):
    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    url = _upload_txt("bp.txt", "Hypertension diagnosis requires repeated blood pressure readings.")
    doc_id = ks.create_document(
        {
            "file_url": url,
            "original_filename": "bp.txt",
            "title": "BP Guideline",
            "organization": "WHO",
            "year": 2021,
            "topic": "hypertension",
            "language": "en",
        }
    )["document_id"]
    _wait_for(lambda: d if (d := ks.get_document({"document_id": doc_id}))["status"] == "stored" else None)

    # AI unavailable -> returns fallback=True with cited passages instead of fabricating
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    fb = ks.answer({"query": "How is hypertension diagnosed?", "language": "en", "filters": {}})
    assert fb["answerable"] is False
    assert fb["decline_reason"] == "ai_unavailable"
    assert fb.get("fallback") is True
    assert len(fb["citations"]) >= 1

    # AI available -> grounded answer with citations
    monkeypatch.setenv("LLM_API_KEY", "llm-test-key")
    monkeypatch.setattr(
        kp,
        "_chat_completion",
        lambda msgs, _rf, _t, _wf: (
            json.dumps({"answerable": True, "answer": "Hypertension requires repeated readings.", "used_chunk_ids": ["chunk_000001"]}),
            "openai/gpt-oss-120b",
        ),
    )
    ans = ks.answer({"query": "How is hypertension diagnosed?", "language": "en", "filters": {}})
    assert ans["answerable"] is True
    assert ans["decline_reason"] is None
    assert ans["citations"][0]["chunk_id"] == "chunk_000001"


def test_postgres_mode_does_not_silently_fallback_to_memory(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setenv("DATABASE_URL", "postgresql://invalid:invalid@127.0.0.1:1/nonexistent")
    with pytest.raises(Exception):
        ks.list_documents({})


def test_llm_429_fails_fast_and_surfaces_provider_limit_message(monkeypatch):
    monkeypatch.setenv("LLM_API_KEY", "llm-test-key")
    calls = {"n": 0}

    def fake_chat(*_a, **_kw):
        calls["n"] += 1
        raise kp.ProviderHTTPError(
            429,
            json.dumps({"error": {"message": "Rate limit reached for model on tokens per day (TPD)"}}),
            {"retry-after": "45"},
        )

    monkeypatch.setattr(kp, "_chat_completion", fake_chat)

    with pytest.raises(AppError) as exc:
        kp.generate_knowledge_llm(
            workflow_id="education-generate",
            prompt_version="explain_v1",
            system_prompt="Write.",
            user_prompt="Topic",
        )
    assert calls["n"] == 1
    assert exc.value.status_code == 503
    assert exc.value.code == "AI_UNAVAILABLE"
    assert "429" in exc.value.error
    assert "tokens per day" in exc.value.error


def test_education_media_returns_quickly_when_audio_is_slow(monkeypatch, tmp_path):
    from services import knowledge_media as media
    from services import education_service as edu

    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    store_data = edu._ensure_mem_edu()
    store_data["education"]["edu_slow"] = {
        "content_id": "edu_slow",
        "topic": "diabetes",
        "language": "en",
        "title": "Diabetes Guide",
        "text": "Keep blood sugar steady. Ask your doctor.",
        "caption": "Diabetes Guide",
        "image_alt_text": "Diabetes Guide",
        "audio_transcript": "Keep blood sugar steady.",
        "key_points": ["Keep blood sugar steady."],
        "review_status": "pending",
    }

    gate = threading.Event()

    def slow_audio(_cid: str):
        gate.wait(timeout=2.0)
        return "https://example.local/audio.wav"

    monkeypatch.setattr(media, "build_audio", slow_audio)
    res = media.generate_many(["edu_slow"], audio_wait_seconds=0.05)
    assert res["edu_slow"]["image_url"] is not None
    assert "audio_pending" in res["edu_slow"]["warnings"]
    gate.set()


def test_education_media_exposes_exact_tts_error_in_warnings_and_pending_queue(monkeypatch, tmp_path):
    from clients import tts_engine
    from services import education_service as edu
    from services import knowledge_media as media

    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    store_data = edu._ensure_mem_edu()
    store_data["education"]["edu_err"] = {
        "content_id": "edu_err",
        "topic": "diabetes",
        "language": "en",
        "title": "Diabetes Guide",
        "text": "Keep blood sugar steady. Ask your doctor.",
        "caption": "Diabetes Guide",
        "image_alt_text": "Diabetes Guide",
        "audio_url": None,
        "audio_transcript": "Keep blood sugar steady.",
        "key_points": ["Keep blood sugar steady."],
        "safety_flags": [],
        "review_status": "pending",
        "created_at": "2026-12-12T00:00:00+02:00",
    }

    def fail_tts(*_a, **_kw):
        raise AppError(503, "TTS_UNAVAILABLE", "Speech synthesis failed: Gemini TTS (429 quota exceeded)")

    monkeypatch.setattr(tts_engine, "synthesize_speech", fail_tts)
    res = media.generate_for("edu_err", image=True, audio=True)
    assert res["image_url"] is not None
    assert res["audio_url"] is None
    assert any("429 quota exceeded" in w for w in res["warnings"])

    pending = edu.pending_list({})
    row = next(i for i in pending["items"] if i["content_id"] == "edu_err")
    assert row["audio_status"] == "failed"
    assert "429 quota exceeded" in (row["media_error"] or "")
