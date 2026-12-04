"""Phase 5 Postgres + pgvector integration tests for Medical Knowledge & Education.

Auto-skipped unless ``MEDASSIST_TEST_POSTGRES_URL`` is set (e.g. pointing to a
disposable ``pgvector/pgvector:pg16`` container with migrations 001..006 applied).
"""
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

_PG_URL = os.environ.get("MEDASSIST_TEST_POSTGRES_URL", "").strip()

pytestmark = pytest.mark.skipif(
    not _PG_URL,
    reason="MEDASSIST_TEST_POSTGRES_URL not set; skipping real Postgres pgvector integration test",
)

_TOKEN = re.compile(r"\w+", re.UNICODE)


def _auth_headers(role: str) -> dict:
    from core.auth_utils import create_access_token

    if role == "patient":
        payload = {"sub": "usr_pat_001", "role": "patient", "patient_id": "pat_001", "doctor_id": None}
    elif role == "doctor":
        payload = {"sub": "usr_doc_003", "role": "doctor", "patient_id": None, "doctor_id": "doc_003"}
    else:
        payload = {"sub": "usr_adm_001", "role": "admin", "patient_id": None, "doctor_id": None}
    return {"Authorization": f"Bearer {create_access_token(payload)}"}


def _fake_embed_raw(texts, _kind):
    from clients import knowledge_providers as kp

    dim = kp.get_embedding_config()["dim"]
    vectors = []
    for text in texts:
        vec = [0.0] * dim
        for tok in _TOKEN.findall(text.lower()):
            h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
            vec[h % dim] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        vectors.append([v / norm for v in vec])
    return vectors


def test_postgres_pgvector_end_to_end(monkeypatch, tmp_path):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "postgres")
    monkeypatch.setenv("DATABASE_URL", _PG_URL)
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.setenv("MEDASSIST_TTS_MODE", "local")
    monkeypatch.setenv("MEDASSIST_WEBHOOK_KEY", "dev_local_gateway_key_secret_123")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "jina")
    monkeypatch.setenv("EMBEDDING_API_KEY", "fake-jina-key")
    monkeypatch.setenv("EMBEDDING_DIM", "1024")
    monkeypatch.setenv("LLM_API_KEY", "fake-llm-key")
    monkeypatch.setenv("RAG_MIN_SCORE", "0.15")

    import database
    from main import app
    from clients import knowledge_providers as kp
    from clients import storage_client
    from services import knowledge_service as ks

    monkeypatch.setattr(database, "DATABASE_URL", _PG_URL)
    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    monkeypatch.setattr(kp, "sleep", lambda _s: None)
    monkeypatch.setattr(kp, "_embed_raw", _fake_embed_raw)

    observed_chunk_ids: list[str] = []

    def _fake_send_llm(messages, _rf, _t, workflow_id):
        chunk_id = observed_chunk_ids[0] if observed_chunk_ids else "chunk_000001"
        if workflow_id == "knowledge-answer":
            return (
                json.dumps(
                    {
                        "answerable": True,
                        "answer": "Metformin is preferred initial therapy for type 2 diabetes.",
                        "used_chunk_ids": [chunk_id],
                    }
                ),
                "openai/gpt-oss-120b",
            )
        return (
            json.dumps(
                {
                    "title": "Managing Type 2 Diabetes",
                    "text": "Metformin helps manage blood sugar in type 2 diabetes. Ask your doctor.",
                    "caption": "Type 2 diabetes care overview.",
                    "image_alt_text": "Card explaining metformin care.",
                    "audio_transcript": "Metformin helps manage blood sugar in type 2 diabetes. Ask your doctor.",
                    "key_points": [
                        "Metformin is a common first-line medicine.",
                        "Target HbA1c is often below 7 percent.",
                        "Ask your doctor for your personal target.",
                    ],
                    "used_chunk_ids": [chunk_id],
                }
            ),
            "openai/gpt-oss-120b",
        )

    monkeypatch.setattr(kp, "_send_llm", _fake_send_llm)

    client = TestClient(app)

    # 1. Admin uploads medical guideline text file
    sample_bytes = (
        b"ADA Standards of Care in Diabetes 2025.\n"
        b"Metformin is the preferred initial pharmacologic agent for the treatment of type 2 diabetes.\n"
        b"Target HbA1c for most nonpregnant adults is below 7.0 percent.\n"
    )
    up = client.post(
        "/api/files/upload",
        headers=_auth_headers("admin"),
        files={"file": ("ada_2025.txt", sample_bytes, "text/plain")},
    )
    assert up.status_code in (200, 201), up.text
    file_url = up.json()["file_url"]

    # 2. N2 Register document -> background ingestion writes to Postgres + pgvector(1024)
    reg = client.post(
        "/api/knowledge/documents",
        headers=_auth_headers("admin"),
        json={
            "file_url": file_url,
            "original_filename": "ada_2025.txt",
            "title": "ADA Diabetes Guidelines 2025",
            "organization": "ADA",
            "year": 2025,
            "topic": "diabetes",
            "language": "en",
            "uploaded_by": "usr_adm_001",
        },
    )
    assert reg.status_code in (200, 201, 202), reg.text
    doc_id = reg.json()["document_id"]

    # Wait for background ingestion to complete in Postgres
    detail_json = None
    for _ in range(50):
        detail = client.get(f"/api/knowledge/documents/{doc_id}", headers=_auth_headers("doctor"))
        assert detail.status_code == 200, detail.text
        detail_json = detail.json()
        if detail_json.get("status") == "stored":
            break
        if detail_json.get("status") == "failed":
            pytest.fail(f"Ingestion failed: {detail_json}")
        time.sleep(0.1)
    assert detail_json is not None and detail_json["status"] == "stored"
    assert detail_json["chunk_count"] >= 1

    # 3. Duplicate upload -> 409 DUPLICATE_DOCUMENT from Postgres sha256 check
    dup = client.post(
        "/api/knowledge/documents",
        headers=_auth_headers("admin"),
        json={
            "file_url": file_url,
            "original_filename": "ada_2025_dup.txt",
            "title": "ADA Duplicate",
            "organization": "ADA",
            "year": 2025,
            "topic": "diabetes",
            "language": "en",
            "uploaded_by": "usr_adm_001",
        },
    )
    assert dup.status_code == 409
    assert dup.json()["code"] == "DUPLICATE_DOCUMENT"

    # 4. N1 Vector Search against pgvector(1024)
    search = client.post(
        "/api/knowledge/search",
        headers=_auth_headers("doctor"),
        json={"query": "first line metformin type 2 diabetes", "language": "en", "filters": {}, "top_k": 5},
    )
    assert search.status_code == 200, search.text
    results = search.json()["results"]
    assert len(results) >= 1
    assert results[0]["source"]["document_id"] == doc_id
    observed_chunk_ids.append(results[0]["chunk_id"])

    # 5. X1 Grounded Answer against pgvector(1024)
    ans = client.post(
        "/api/knowledge/answer",
        headers=_auth_headers("doctor"),
        json={"query": "What is first-line therapy for type 2 diabetes?", "language": "en", "filters": {}, "top_k": 5},
    )
    assert ans.status_code == 200, ans.text
    assert ans.json()["answerable"] is True
    assert len(ans.json()["citations"]) >= 1

    # 6. N9 Generate Patient Education (pending)
    gen = client.post(
        "/api/education/generate",
        headers=_auth_headers("doctor"),
        json={
            "topic": "Metformin for Type 2 Diabetes",
            "languages": ["en"],
            "requested_by": "usr_doc_003",
        },
    )
    assert gen.status_code in (200, 201), gen.text
    items = gen.json()["items"]
    assert len(items) == 1
    content_id = items[0]["content_id"]
    assert items[0]["review_status"] == "pending"

    # 7. Patient cannot access pending education (403 CONTENT_NOT_APPROVED)
    pat_get = client.get(f"/api/education/{content_id}?audience=patient")
    assert pat_get.status_code == 403
    assert pat_get.json()["code"] == "CONTENT_NOT_APPROVED"

    # 8. N5 Delete document while referenced by education_sources -> 409 DOCUMENT_IN_USE
    del_in_use = client.delete(f"/api/knowledge/documents/{doc_id}", headers=_auth_headers("admin"))
    assert del_in_use.status_code == 409
    assert del_in_use.json()["code"] == "DOCUMENT_IN_USE"

    # 9. N10 Pending queue is doctor-only (admin -> 403, doctor -> 200)
    assert client.get("/api/education/pending", headers=_auth_headers("admin")).status_code == 403
    pend = client.get("/api/education/pending", headers=_auth_headers("doctor"))
    assert pend.status_code == 200
    assert any(item["content_id"] == content_id for item in pend.json()["items"])

    # 10. S4 Approval is doctor-only (admin -> 403, doctor -> 200)
    adm_app = client.post(
        "/api/approvals",
        headers=_auth_headers("admin"),
        json={
            "entity_type": "education_content",
            "entity_id": content_id,
            "decision": "approve",
        },
    )
    assert adm_app.status_code == 403

    doc_app = client.post(
        "/api/approvals",
        headers=_auth_headers("doctor"),
        json={
            "entity_type": "education_content",
            "entity_id": content_id,
            "decision": "approve",
        },
    )
    assert doc_app.status_code == 200, doc_app.text

    # 11. Patient can now read approved content and list it in N8
    pat_get_ok = client.get(f"/api/education/{content_id}?audience=patient")
    assert pat_get_ok.status_code == 200
    assert pat_get_ok.json()["review_status"] == "approved"

    pat_list = client.get("/api/education?audience=patient")
    assert pat_list.status_code == 200
    assert any(item["content_id"] == content_id for item in pat_list.json()["items"])

    # 12. N6 Reingest document in Postgres and wait for completion
    reing = client.post(
        f"/api/knowledge/documents/{doc_id}/reingest",
        headers=_auth_headers("admin"),
    )
    assert reing.status_code in (200, 202), reing.text
    for _ in range(50):
        detail = client.get(f"/api/knowledge/documents/{doc_id}", headers=_auth_headers("doctor"))
        if detail.status_code == 200 and detail.json().get("status") == "stored":
            break
        time.sleep(0.1)
    assert detail.json().get("status") == "stored"
