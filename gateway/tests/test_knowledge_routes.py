"""Phase 3 tests: Knowledge & Education HTTP routes, RBAC, media, and doctor-only approvals."""
from __future__ import annotations

import hashlib
import json
import math
import os
import re
import sys
import time

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from main import app  # noqa: E402
from clients import knowledge_providers as kp  # noqa: E402
from clients import storage_client  # noqa: E402
from core.auth_utils import create_access_token  # noqa: E402
from repositories import store  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services import knowledge_service as ks  # noqa: E402

_TOKEN = re.compile(r"\w+", re.UNICODE)
client = TestClient(app)


def _auth_headers(role: str) -> dict:
    if role == "patient":
        payload = {"sub": "usr_pat_001", "role": "patient", "patient_id": "pat_001", "doctor_id": None}
    elif role == "doctor":
        payload = {"sub": "usr_doc_003", "role": "doctor", "patient_id": None, "doctor_id": "doc_003"}
    else:
        payload = {"sub": "usr_adm_001", "role": "admin", "patient_id": None, "doctor_id": None}
    return {"Authorization": f"Bearer {create_access_token(payload)}"}


def _fake_embed_raw(texts, _kind):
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


def _wait_stored(doc_id: str, headers: dict):
    end = time.time() + 5.0
    while time.time() < end:
        res = client.get(f"/api/knowledge/documents/{doc_id}", headers=headers)
        if res.status_code == 200 and res.json()["status"] in ("stored", "failed"):
            return res.json()
        time.sleep(0.05)
    raise AssertionError("timed out waiting for ingestion")


@pytest.fixture(autouse=True)
def clean_routes_state(monkeypatch, tmp_path):
    reset_memory_store()
    ks.reset_knowledge_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.setenv("MEDASSIST_TTS_MODE", "local")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "jina")
    monkeypatch.setenv("EMBEDDING_API_KEY", "jina-test")
    monkeypatch.setenv("EMBEDDING_DIM", "1024")
    monkeypatch.setenv("LLM_API_KEY", "llm-test")
    monkeypatch.setenv("RAG_MIN_SCORE", "0.15")
    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    monkeypatch.setattr(kp, "sleep", lambda _s: None)
    monkeypatch.setattr(kp, "_embed_raw", _fake_embed_raw)


def _ingest_sample_doc():
    adm = _auth_headers("admin")
    up = client.post(
        "/api/files/upload",
        headers=adm,
        files={"file": ("hba1c_guide.txt", b"HbA1c reflects average blood glucose over two to three months.", "text/plain")},
    )
    assert up.status_code == 201
    created = client.post(
        "/api/knowledge/documents",
        headers=adm,
        json={
            "file_url": up.json()["file_url"],
            "original_filename": "hba1c_guide.txt",
            "title": "HbA1c Clinical Guide",
            "organization": "WHO",
            "year": 2024,
            "topic": "diabetes",
            "language": "en",
        },
    )
    assert created.status_code == 202
    doc_id = created.json()["document_id"]
    doc = _wait_stored(doc_id, adm)
    assert doc["status"] == "stored"
    return doc_id


def test_rbac_enforced_across_knowledge_and_education_endpoints():
    pat = _auth_headers("patient")
    doc = _auth_headers("doctor")
    adm = _auth_headers("admin")

    # Upload, N2, N5, N6 -> admin only (doctor & patient get 403)
    for hdr in (pat, doc):
        r_up = client.post("/api/files/upload", headers=hdr, files={"file": ("a.txt", b"hello", "text/plain")})
        assert r_up.status_code == 403
        r_n2 = client.post("/api/knowledge/documents", headers=hdr, json={"file_url": "https://x/a.txt", "title": "A", "language": "en"})
        assert r_n2.status_code == 403
        r_n5 = client.delete("/api/knowledge/documents/kdoc_0001", headers=hdr)
        assert r_n5.status_code == 403
        r_n6 = client.post("/api/knowledge/documents/kdoc_0001/reingest", headers=hdr)
        assert r_n6.status_code == 403

    # N1, X1, N3, N4, N9, X2 -> doctor & admin allowed, patient 403
    assert client.post("/api/knowledge/search", headers=pat, json={"query": "hba1c", "language": "en", "filters": {}}).status_code == 403
    assert client.post("/api/knowledge/answer", headers=pat, json={"query": "hba1c", "language": "en", "filters": {}}).status_code == 403
    assert client.get("/api/knowledge/documents", headers=pat).status_code == 403
    assert client.get("/api/knowledge/documents/kdoc_0001", headers=pat).status_code == 403
    assert client.post("/api/education/generate", headers=pat, json={"topic": "diabetes", "languages": ["en"]}).status_code == 403
    assert client.post("/api/education/edu_0001/media", headers=pat).status_code == 403

    assert client.get("/api/knowledge/documents", headers=doc).status_code == 200
    assert client.get("/api/knowledge/documents", headers=adm).status_code == 200

    # N7 / N8 audience=doctor requires doctor/admin auth
    assert client.get("/api/education?audience=doctor").status_code == 401
    assert client.get("/api/education?audience=doctor", headers=pat).status_code == 403
    assert client.get("/api/education?audience=doctor", headers=doc).status_code == 200
    assert client.get("/api/education?audience=patient").status_code == 200

    # N10 pending & S4 education_content approval -> doctor ONLY (admin & patient get 403)
    assert client.get("/api/education/pending").status_code == 401
    assert client.get("/api/education/pending", headers=pat).status_code == 403
    assert client.get("/api/education/pending", headers=adm).status_code == 403
    assert client.get("/api/education/pending", headers=doc).status_code == 200

    assert (
        client.post(
            "/api/approvals",
            headers=adm,
            json={"entity_type": "education_content", "entity_id": "edu_0001", "decision": "approve"},
        ).status_code
        == 403
    )


def test_n9_no_sources_and_end_to_end_generation_review_edit_and_media(monkeypatch):
    doc_h = _auth_headers("doctor")
    adm_h = _auth_headers("admin")

    # 422 NO_SOURCES_FOUND when knowledge base is empty
    empty_gen = client.post("/api/education/generate", headers=doc_h, json={"topic": "diabetes", "languages": ["en"]})
    assert empty_gen.status_code == 422 and empty_gen.json()["code"] == "NO_SOURCES_FOUND"

    _ingest_sample_doc()

    # First LLM call returns unsafe dosing/diagnosis -> safety screen triggers rewrite
    calls = {"n": 0}

    def fake_llm(messages, _rf, _t, _wf):
        calls["n"] += 1
        sys_msg = messages[0]["content"]
        if "translate" in sys_msg.lower():
            return (
                json.dumps(
                    {
                        "title": "ما هو السكر التراكمي؟",
                        "text": "يقيس تحليل HbA1c متوسط السكر في الدم خلال شهرين إلى ثلاثة أشهر. اسأل طبيبك.",
                        "caption": "رسم يوضح متوسط السكر.",
                        "image_alt_text": "بطاقة توضيحية عن السكر التراكمي.",
                        "audio_transcript": "يقيس تحليل HbA1c متوسط السكر في الدم. اسأل طبيبك.",
                        "key_points": ["يقيس متوسط السكر.", "يغطي شهرين إلى ثلاثة أشهر.", "اسأل طبيبك."],
                    }
                ),
                "openai/gpt-oss-120b",
            )
        if calls["n"] == 1:
            return (
                json.dumps(
                    {
                        "title": "What is HbA1c?",
                        "text": "You have diabetes. Take 500 mg twice daily.",
                        "caption": "HbA1c chart.",
                        "image_alt_text": "HbA1c diagram.",
                        "audio_transcript": "Take 500 mg twice daily.",
                        "key_points": ["Take 500 mg."],
                        "used_chunk_ids": ["chunk_000001"],
                    }
                ),
                "openai/gpt-oss-120b",
            )
        return (
            json.dumps(
                {
                    "title": "What is HbA1c?",
                    "text": "HbA1c reflects average blood glucose over two to three months. Ask your doctor.",
                    "caption": "Simple HbA1c overview.",
                    "image_alt_text": "Card showing HbA1c over three months.",
                    "audio_transcript": "HbA1c reflects average blood glucose over two to three months. Ask your doctor.",
                    "key_points": ["Measures average blood glucose.", "Covers two to three months.", "Ask your doctor."],
                    "used_chunk_ids": ["chunk_000001"],
                }
            ),
            "openai/gpt-oss-120b",
        )

    monkeypatch.setattr(kp, "_chat_completion", fake_llm)
    gen = client.post("/api/education/generate", headers=doc_h, json={"topic": "HbA1c blood glucose", "languages": ["en", "ar"]})
    assert gen.status_code == 201
    items = gen.json()["items"]
    assert len(items) == 2
    en_id = items[0]["content_id"]
    assert items[0]["review_status"] == "pending"
    assert items[0]["image_url"] and "/api/knowledge/media/images/" in items[0]["image_url"]
    assert items[0]["audio_url"] and "/api/knowledge/media/audio/" in items[0]["audio_url"]

    # Generated SVG and WAV are readable via public media endpoint
    img_path = "/api/" + items[0]["image_url"].split("/api/", 1)[1]
    aud_path = "/api/" + items[0]["audio_url"].split("/api/", 1)[1]
    assert client.get(img_path).status_code == 200
    assert b"<svg" in client.get(img_path).content
    assert client.get(aud_path).status_code == 200

    # Patient CANNOT see pending content in N7 or N8
    assert client.get("/api/education?audience=patient").json()["total"] == 0
    assert client.get(f"/api/education/{en_id}?audience=patient").status_code == 403
    assert client.get(f"/api/education/{en_id}?audience=doctor", headers=doc_h).status_code == 200

    # Doctor sees it in N10 pending queue (newest first, with image, audio_url, and audio_status='ready')
    pend = client.get("/api/education/pending", headers=doc_h)
    assert pend.status_code == 200 and pend.json()["total"] == 2
    assert pend.json()["items"][0]["created_at"] >= pend.json()["items"][1]["created_at"]
    pend_en = next(i for i in pend.json()["items"] if i["content_id"] == en_id)
    assert pend_en["image"]["url"] == items[0]["image_url"]
    assert pend_en["audio_url"] == items[0]["audio_url"]
    assert pend_en["audio_status"] == "ready"
    assert pend_en["media_error"] is None

    # Doctor N8 get_content also includes audio_status and media_error
    doc_item = client.get(f"/api/education/{en_id}?audience=doctor", headers=doc_h)
    assert doc_item.status_code == 200
    assert doc_item.json()["audio_status"] == "ready"
    assert doc_item.json()["media_error"] is None

    # Admin CANNOT approve education_content
    assert (
        client.post(
            "/api/approvals",
            headers=adm_h,
            json={"entity_type": "education_content", "entity_id": en_id, "decision": "approve"},
        ).status_code
        == 403
    )

    # Doctor edits & approves -> updates content, refreshes media, and unlocks for patients
    app_res = client.post(
        "/api/approvals",
        headers=doc_h,
        json={
            "entity_type": "education_content",
            "entity_id": en_id,
            "decision": "edit",
            "edited_fields": {"text": "Updated doctor-verified HbA1c explanation. Ask your doctor."},
        },
    )
    assert app_res.status_code == 200
    assert app_res.json()["review_status"] == "approved"
    assert app_res.json()["reviewed_by"] == "doc_003"

    # Duplicate approval -> 409 ALREADY_REVIEWED
    assert (
        client.post(
            "/api/approvals",
            headers=doc_h,
            json={"entity_type": "education_content", "entity_id": en_id, "decision": "approve"},
        ).status_code
        == 409
    )

    # Patient now sees approved item (without doctor-only safety_flags)
    pat_item = client.get(f"/api/education/{en_id}?audience=patient")
    assert pat_item.status_code == 200
    assert "safety_flags" not in pat_item.json()
    assert pat_item.json()["text"].startswith("Updated doctor-verified")
    assert pat_item.json()["image"]["url"] != items[0]["image_url"]  # rebuilt on edit

    # X2 regenerate media
    regen = client.post(f"/api/education/{en_id}/media", headers=adm_h)
    assert regen.status_code == 200 and regen.json()["image_url"] and regen.json()["audio_url"]
    assert any(a["action"] == "education_media_generated" for a in store._MEM_STORE["audit_log"])


def test_n9_extractive_fallback_when_ai_unavailable(monkeypatch):
    doc_h = _auth_headers("doctor")
    _ingest_sample_doc()
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)

    res = client.post("/api/education/generate", headers=doc_h, json={"topic": "HbA1c blood glucose", "languages": ["en"]})
    assert res.status_code == 201
    item = res.json()["items"][0]
    assert item["source"] == "fallback"
    assert "fallback_extractive_draft" in item["safety_flags"]


def test_knowledge_signed_upload_init_and_supabase_error_detail(monkeypatch):
    import httpx

    adm_h = _auth_headers("admin")
    doc_h = _auth_headers("doctor")

    # Admin-only RBAC
    assert (
        client.post(
            "/api/knowledge/uploads/init",
            headers=doc_h,
            json={"file_name": "who.pdf", "content_type": "application/pdf", "file_size_bytes": 1024},
        ).status_code
        == 403
    )

    # Validation checks
    bad_ext = client.post(
        "/api/knowledge/uploads/init",
        headers=adm_h,
        json={"file_name": "image.png", "content_type": "image/png", "file_size_bytes": 1024},
    )
    assert bad_ext.status_code == 400 and bad_ext.json()["code"] == "UNSUPPORTED_FILE_TYPE"

    too_big = client.post(
        "/api/knowledge/uploads/init",
        headers=adm_h,
        json={"file_name": "huge.pdf", "content_type": "application/pdf", "file_size_bytes": 30 * 1024 * 1024},
    )
    assert too_big.status_code == 400 and too_big.json()["code"] == "INVALID_INPUT"

    # Local mode returns local backend so client falls back cleanly
    local_res = client.post(
        "/api/knowledge/uploads/init",
        headers=adm_h,
        json={"file_name": "who.pdf", "content_type": "application/octet-stream", "file_size_bytes": 6_600_000},
    )
    assert local_res.status_code == 201
    assert local_res.json()["storage_backend"] == "local"
    assert local_res.json()["headers"] == {"Content-Type": "application/pdf"}
    assert "/api/files/raw/knowledge/uploads/" in local_res.json()["file_url"]

    # Supabase mode returns direct signed PUT URL
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_jwt")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "medassist-files")
    monkeypatch.setenv("SUPABASE_PUBLIC_BUCKET", "medassist-files")

    real_async = httpx.AsyncClient

    def ok_handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(200, json={"url": "/object/upload/sign/medassist-files/knowledge/uploads/x.pdf?token=abc"})

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real_async(transport=httpx.MockTransport(ok_handler), **kw))

    supa_res = client.post(
        "/api/knowledge/uploads/init",
        headers=adm_h,
        json={"file_name": "who_diabetes.pdf", "content_type": "application/pdf", "file_size_bytes": 6_900_000},
    )
    assert supa_res.status_code == 201
    body = supa_res.json()
    assert body["storage_backend"] == "supabase"
    assert body["upload_url"].startswith("https://proj.supabase.co/storage/v1/object/upload/sign/")
    assert body["method"] == "PUT"
    assert "/api/files/raw/knowledge/uploads/" in body["file_url"]

    # Supabase 400 JSON detail is surfaced instead of swallowed
    def err_handler(req: httpx.Request) -> httpx.Response:
        return httpx.Response(400, json={"statusCode": "404", "error": "Bucket not found", "message": "Bucket not found"})

    monkeypatch.setattr(httpx, "AsyncClient", lambda **kw: real_async(transport=httpx.MockTransport(err_handler), **kw))
    fail_res = client.post(
        "/api/files/upload",
        headers=adm_h,
        files={"file": ("small.pdf", b"%PDF-1.4", "application/pdf")},
    )
    assert fail_res.status_code == 502
    assert fail_res.json()["code"] == "STORAGE_UPLOAD_FAILED"
    assert "Bucket not found" in fail_res.json()["error"]


def test_patch_knowledge_document_updates_metadata_and_enforces_admin_rbac():
    doc_id = _ingest_sample_doc()
    adm_h = _auth_headers("admin")
    doc_h = _auth_headers("doctor")
    pat_h = _auth_headers("patient")

    # RBAC: non-admin rejected
    for hdr in (pat_h, doc_h):
        assert client.patch(f"/api/knowledge/documents/{doc_id}", headers=hdr, json={"title": "Hacked"}).status_code == 403

    # Validation checks
    assert client.patch(f"/api/knowledge/documents/{doc_id}", headers=adm_h, json={}).status_code == 400
    assert client.patch(f"/api/knowledge/documents/{doc_id}", headers=adm_h, json={"title": "   "}).status_code == 400
    assert client.patch(f"/api/knowledge/documents/{doc_id}", headers=adm_h, json={"year": 1800}).status_code == 400
    assert client.patch(f"/api/knowledge/documents/{doc_id}", headers=adm_h, json={"language": "fr"}).status_code == 400
    assert client.patch("/api/knowledge/documents/kdoc_9999", headers=adm_h, json={"title": "Missing"}).status_code == 404

    # Happy path
    res = client.patch(
        f"/api/knowledge/documents/{doc_id}",
        headers=adm_h,
        json={
            "title": "WHO Diabetes Report (Edited)",
            "organization": "World Health Organization",
            "year": 2016,
            "topic": "diabetes mellitus",
            "language": "ar",
        },
    )
    assert res.status_code == 200
    updated = res.json()
    assert updated["document_id"] == doc_id
    assert updated["title"] == "WHO Diabetes Report (Edited)"
    assert updated["organization"] == "World Health Organization"
    assert updated["year"] == 2016
    assert updated["topic"] == "diabetes mellitus"
    assert updated["language"] == "ar"

    fetched = client.get(f"/api/knowledge/documents/{doc_id}", headers=adm_h)
    assert fetched.status_code == 200 and fetched.json()["title"] == "WHO Diabetes Report (Edited)"
    assert any(a["action"] == "document_updated" and a["entity_id"] == doc_id for a in store._MEM_STORE["audit_log"])
