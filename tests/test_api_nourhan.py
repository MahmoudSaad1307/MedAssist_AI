"""Knowledge base, education, shared services (N1-N10, S1-S6)."""
from __future__ import annotations

from pathlib import Path

import pytest

from tests.conftest import wait_for

SAMPLES = Path(__file__).resolve().parent.parent / "sample_data"
DOC_FIELDS = {"document_id", "title", "organization", "year", "topic", "language", "status", "chunk_count",
              "error_message", "uploaded_at"}


def _upload(client, name: str) -> str:
    with open(SAMPLES / name, "rb") as fh:
        r = client.post("/api/files/upload", files={"file": (name, fh, "text/plain")})
    assert r.status_code == 201, r.text
    return r.json()["file_url"]


def _upload_variant(client, name: str, suffix: str) -> str:
    """Upload a slightly different copy of a sample file (so it is not a duplicate)."""
    data = (SAMPLES / name).read_bytes() + f"\nVariant {suffix}.\n".encode()
    r = client.post("/api/files/upload", files={"file": (f"variant_{name}", data, "text/plain")})
    assert r.status_code == 201, r.text
    return r.json()["file_url"]


def _ingest(client, name: str, language: str, title: str, topic: str = "diabetes", variant: str | None = None) -> str:
    url = _upload_variant(client, name, variant) if variant else _upload(client, name)
    r = client.post("/webhook/knowledge-documents-create", json={
        "file_url": url, "original_filename": name, "title": title, "organization": "MedAssist Demo",
        "year": 2026, "topic": topic, "language": language, "uploaded_by": "user_001"})
    assert r.status_code == 202, r.text
    assert r.json()["status"] == "uploaded"
    doc_id = r.json()["document_id"]

    def stored():
        d = client.post("/webhook/knowledge-documents-get", json={"document_id": doc_id}).json()
        assert d["status"] != "failed", d
        return d if d["status"] == "stored" else None

    doc = wait_for(stored)
    assert set(doc) == DOC_FIELDS and doc["chunk_count"] >= 1
    return doc_id


@pytest.fixture(scope="module")
def docs(app_client):
    from tests import fakes
    from app.providers import embeddings
    # module-scoped ingestion needs the fake embedder too
    original = embeddings._embed_raw
    embeddings._embed_raw = fakes.fake_embed_raw
    try:
        en = _ingest(app_client, "synthetic_hba1c_guide_en.txt", "en", "Synthetic HbA1c guide")
        ar = _ingest(app_client, "synthetic_hba1c_guide_ar.txt", "ar", "دليل السكر التراكمي")
    finally:
        embeddings._embed_raw = original
    return {"en": en, "ar": ar}


# ------------------------------------------------------------------ N1
def test_n1_search_returns_exact_passages_with_sources(client, docs):
    r = client.post("/webhook/knowledge-search", json={
        "query": "What does a high HbA1c mean?", "language": "en",
        "filters": {"organization": None, "topic": None, "year_from": None}, "top_k": 5})
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["answerable"] is True and body["message"] is None and body["total"] == len(body["results"])
    top = body["results"][0]
    assert set(top) == {"chunk_id", "text", "score", "relevance_label", "source"}
    assert set(top["source"]) == {"document_id", "title", "organization", "year", "page", "topic", "url"}
    assert top["relevance_label"] in ("high", "medium", "low")
    scores = [x["score"] for x in body["results"]]
    assert scores == sorted(scores, reverse=True)


def test_n1_filters_and_decline(client, docs):
    r = client.post("/api/knowledge/search", json={"query": "HbA1c", "language": "en",
                                                   "filters": {"organization": "Nobody", "topic": None,
                                                               "year_from": None}})
    assert r.json() == {"query": "HbA1c", "answerable": False, "message": "No reliable source found for this question",
                        "results": [], "total": 0}
    r = client.post("/api/knowledge/search", json={"query": "zzzz qqqq", "language": "en",
                                                   "filters": {"organization": None, "topic": None, "year_from": None}})
    assert r.json()["answerable"] is False


def test_n1_errors(client):
    base = {"query": "x", "language": "en", "filters": {"organization": None, "topic": None, "year_from": None}}
    r = client.post("/webhook/knowledge-search", json={**base, "language": "fr"})
    assert r.status_code == 400 and r.json()["code"] == "UNSUPPORTED_LANGUAGE"
    r = client.post("/webhook/knowledge-search", json={**base, "top_k": 11})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_INPUT"
    r = client.post("/webhook/knowledge-search", json={**base, "query": "q" * 501})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_INPUT"


def test_knowledge_answer_addition(client, docs):
    r = client.post("/api/knowledge/answer", json={"query": "What does a high HbA1c mean?", "language": "en",
                                                   "filters": {"organization": None, "topic": None, "year_from": None}})
    assert r.status_code == 200, r.text
    assert r.json()["answerable"] is True and r.json()["citations"]
    assert r.json()["decline_reason"] is None and r.json()["prompt_version"] == "answer_v2"


def test_knowledge_answer_reads_bracketed_chunk_ids_and_reports_a_decline(client, docs, monkeypatch):
    import json
    import re
    from app.providers import llm
    replies = []

    def chat(messages, response_format, temperature, workflow_id):
        ids = re.findall(r"\[(chunk_\d+)\]", messages[1]["content"])
        return json.dumps(replies.pop(0)(ids)), "fake-model"

    monkeypatch.setattr(llm, "_chat_completion", chat)
    body = {"query": "What does a high HbA1c mean?", "language": "en",
            "filters": {"organization": None, "topic": None, "year_from": None}}
    # The model copies the brackets around the id: still matched, and cited once only.
    replies.append(lambda ids: {"answerable": True, "answer": "Average sugar.", "used_chunk_ids": [f"[{ids[0]}]", ids[0]]})
    r = client.post("/api/knowledge/answer", json=body)
    assert r.json()["answerable"] is True and len(r.json()["citations"]) == 1
    # The model finds the passages do not answer it -> the reason is reported.
    replies.append(lambda ids: {"answerable": False, "answer": None, "used_chunk_ids": []})
    r = client.post("/api/knowledge/answer", json=body)
    assert r.json()["answerable"] is False and r.json()["decline_reason"] == "not_in_passages"


def test_search_then_answer_embeds_the_question_once(client, docs, monkeypatch):
    from app.providers import embeddings
    from tests import fakes
    calls = []

    def counting(texts, kind):
        calls.append(kind)
        return fakes.fake_embed_raw(texts, kind)

    monkeypatch.setattr(embeddings, "_embed_raw", counting)
    body = {"query": "HbA1c average blood sugar months", "language": "en",
            "filters": {"organization": None, "topic": None, "year_from": None}}
    assert client.post("/webhook/knowledge-search", json=body).status_code == 200
    assert client.post("/api/knowledge/answer", json=body).status_code == 200
    assert calls == ["query"]


# ------------------------------------------------------------------ N2-N6
def test_n2_errors(client):
    base = {"file_url": "http://testserver/files/uploads/nope.pdf", "original_filename": "nope.pdf",
            "title": "t", "language": "en"}
    r = client.post("/webhook/knowledge-documents-create", json=base)
    assert r.status_code == 404 and r.json()["code"] == "FILE_NOT_FOUND"
    r = client.post("/webhook/knowledge-documents-create", json={**base, "original_filename": "x.exe",
                                                                  "file_url": "http://testserver/files/x.exe"})
    assert r.status_code == 400 and r.json()["code"] == "UNSUPPORTED_FILE_TYPE"


def test_n3_n4_list_and_get(client, docs):
    r = client.post("/webhook/knowledge-documents-list", json={"status": "stored", "topic": None, "limit": 50})
    ids = [d["document_id"] for d in r.json()["items"]]
    assert docs["en"] in ids and docs["ar"] in ids
    r = client.get("/api/knowledge/documents/kdoc_9999")
    assert r.status_code == 404 and r.json()["code"] == "DOCUMENT_NOT_FOUND"


def test_n6_reingest_failure_path_for_missing_file(client):
    # kdoc_0001 from the seed points at http://gateway:8000/files/example_guideline.pdf which does not exist here
    r = client.post("/api/knowledge/documents/kdoc_0001/reingest")
    assert r.status_code == 202 and r.json() == {"document_id": "kdoc_0001", "status": "uploaded"}
    doc = wait_for(lambda: (lambda d: d if d["status"] == "failed" else None)(
        client.get("/api/knowledge/documents/kdoc_0001").json()))
    assert doc["error_message"] and doc["chunk_count"] == 0


def test_n6_reingest_success(client, docs):
    r = client.post("/webhook/knowledge-documents-reingest", json={"document_id": docs["ar"]})
    assert r.status_code == 202
    wait_for(lambda: client.get(f"/api/knowledge/documents/{docs['ar']}").json()["status"] == "stored")


# ------------------------------------------------------------------ N7-N10 + S4
def test_n9_generate_review_and_publish(client, docs):
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en", "ar"],
                                                          "requested_by": "user_001"})
    assert r.status_code == 201, r.text
    items = r.json()["items"]
    assert [i["language"] for i in items] == ["en", "ar"]
    assert all(i["review_status"] == "pending" for i in items)
    en_id, ar_id = items[0]["content_id"], items[1]["content_id"]

    # pending -> patient cannot see it
    r = client.post("/webhook/education-get", json={"content_id": en_id, "audience": "patient"})
    assert r.status_code == 403 and r.json()["code"] == "CONTENT_NOT_APPROVED"
    assert en_id not in {i["content_id"] for i in client.get("/api/education", params={"audience": "patient"}).json()["items"]}

    # N10 shows exact source passages
    pending = client.post("/webhook/education-pending-list", json={"language": None, "limit": 50}).json()["items"]
    item = next(i for i in pending if i["content_id"] == en_id)
    assert item["source_passages"] and item["source_passages"][0]["text"]
    assert set(item) == {"content_id", "topic", "language", "title", "text", "caption", "alt_text",
                         "audio_transcript", "source_passages", "created_at", "image", "audio_url",
                         "safety_flags"}

    # S4 approve (Karim's gate) -> visible to patients
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": en_id,
                                            "decision": "approve", "reviewer_id": "doc_003",
                                            "edited_fields": None, "reason": None})
    assert r.status_code == 200, r.text
    r = client.get(f"/api/education/{en_id}", params={"audience": "patient"})
    assert r.status_code == 200
    body = r.json()
    assert body["review_status"] == "approved" and body["reviewed_by"] == "doc_003"
    assert body["sources"] and body["audio"]["transcript"]
    assert body["translations"] == []  # Arabic version is not approved yet -> hidden from patients
    doctor_view = client.get(f"/api/education/{en_id}", params={"audience": "doctor"}).json()
    assert doctor_view["translations"] == [{"language": "ar", "content_id": ar_id}]

    # reject the Arabic version needs a reason
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": ar_id,
                                            "decision": "reject", "reviewer_id": "doc_003", "reason": None})
    assert r.status_code == 400
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": ar_id,
                                            "decision": "reject", "reviewer_id": "doc_003",
                                            "reason": "Translation needs work"})
    assert r.json()["review_status"] == "rejected"

    # N5: a cited document cannot be deleted
    r = client.post("/webhook/knowledge-documents-delete", json={"document_id": docs["en"]})
    assert r.status_code == 409 and r.json()["code"] == "DOCUMENT_IN_USE"


def test_n9_errors(client):
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["fr"]})
    assert r.status_code == 400 and r.json()["code"] == "UNSUPPORTED_LANGUAGE"
    r = client.post("/webhook/education-generate", json={"topic": "zzqx unrelated words", "languages": ["en"]})
    assert r.status_code == 422 and r.json()["code"] == "NO_SOURCES_FOUND"


def test_seeded_education_edit_and_errors(client):
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": "edu_0001",
                                            "decision": "edit", "reviewer_id": "doc_003",
                                            "edited_fields": {"text": "Corrected text"}})
    assert r.status_code == 200 and r.json()["review_status"] == "approved"
    assert client.get("/api/education/edu_0001", params={"audience": "patient"}).json()["text"] == "Corrected text"
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": "edu_9999",
                                            "decision": "approve", "reviewer_id": "doc_003"})
    assert r.status_code == 404 and r.json()["code"] == "ENTITY_NOT_FOUND"
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": "edu_0002",
                                            "decision": "edit", "reviewer_id": "doc_003",
                                            "edited_fields": {"diagnosis": "x"}})
    assert r.status_code == 400
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": "edu_0002",
                                            "decision": "approve", "reviewer_id": "doc_999"})
    assert r.status_code == 400 and r.json()["code"] == "INVALID_INPUT"
    r = client.get("/api/education/edu_9999", params={"audience": "doctor"})
    assert r.status_code == 404 and r.json()["code"] == "CONTENT_NOT_FOUND"
    r = client.get("/api/education", params={"audience": "patient", "language": "fr"})
    assert r.status_code == 400 and r.json()["code"] == "UNSUPPORTED_LANGUAGE"


def test_n5_delete_uncited_document_removes_chunks(client, docs):
    from app import db
    from tests import fakes
    from app.providers import embeddings
    embeddings._embed_raw = fakes.fake_embed_raw
    doc_id = _ingest(client, "synthetic_hba1c_guide_en.txt", "en", "Temporary copy", topic="temp", variant="n5")
    r = client.delete(f"/api/knowledge/documents/{doc_id}")
    assert r.json() == {"document_id": doc_id, "deleted": True}
    assert db.fetch_one("SELECT count(*) AS n FROM knowledge_chunks WHERE document_id = %s", (doc_id,))["n"] == 0


# ------------------------------------------------------------------ S1-S6
def test_s1_tts_long_text_is_split_and_joined(client):
    r = client.post("/api/tts", json={"text": "It is time for your evening medication. " * 20, "language": "en",
                                      "voice": None, "speed": 1.0})
    assert r.status_code == 200, r.text
    body = r.json()
    assert set(body) == {"audio_url", "duration_seconds", "characters"}
    assert body["duration_seconds"] > 0.1
    audio = client.get(body["audio_url"].replace("http://testserver", ""))
    assert audio.status_code == 200 and audio.content[:4] == b"RIFF"
    r = client.post("/api/tts", json={"text": "x" * 5001, "language": "en"})
    assert r.status_code == 400 and r.json()["code"] == "TEXT_TOO_LONG"


def test_s2_llm_with_and_without_schema(client):
    r = client.post("/api/llm", json={"workflow_id": "demo", "prompt_version": "v1", "system_prompt": "Say hi",
                                      "user_prompt": "hi", "response_schema": None, "temperature": 0.2})
    assert r.status_code == 200 and isinstance(r.json()["output"], str)
    schema = {"type": "object", "properties": {"date_from": {"type": "string"}}, "required": ["date_from"]}
    r = client.post("/api/llm", json={"workflow_id": "demo", "prompt_version": "v1", "system_prompt": "x",
                                      "user_prompt": "y", "response_schema": schema})
    assert r.status_code == 200 and "date_from" in r.json()["output"]
    assert set(r.json()) == {"output", "model", "prompt_version", "latency_ms"}
    r = client.post("/api/llm", json={"workflow_id": "demo", "prompt_version": "v1", "system_prompt": "x",
                                      "user_prompt": "y" * 30000})
    assert r.status_code == 400 and r.json()["code"] == "INPUT_TOO_LONG"


def test_s3_embed(client):
    from app.config import settings
    r = client.post("/api/embed", json={"texts": ["first passage", "النص الثاني"]})
    assert r.status_code == 200
    assert r.json()["dimensions"] == settings.EMBEDDING_DIM and len(r.json()["vectors"]) == 2
    r = client.post("/api/embed", json={"texts": ["x"] * 65})
    assert r.status_code == 400


def test_s5_audit_and_llm_calls_are_audited(client):
    r = client.post("/api/audit", json={"actor": "user_001", "action": "education_generated",
                                        "workflow_id": "education-generate", "entity_type": "education_content",
                                        "entity_id": "edu_0001", "model": None, "prompt_version": None})
    assert r.status_code == 200 and r.json()["audit_id"].startswith("aud_")
    from app import db
    n = db.fetch_one("SELECT count(*) AS n FROM audit_log WHERE action = 'llm_call'")["n"]
    assert n >= 1


def test_s6_transcribe(client):
    url = _upload(client, "synthetic_hba1c_guide_en.txt").replace(".txt", ".txt")  # any stored file works with the fake
    r = client.post("/api/transcribe", json={"audio_url": url, "language": "en"})
    assert r.status_code == 200, r.text
    assert r.json() == {"transcript": "The pain is still there at night", "language": "en", "duration_seconds": 3.1}
    r = client.post("/api/transcribe", json={"audio_url": "http://testserver/files/uploads/missing.wav",
                                             "language": "en"})
    assert r.status_code == 404 and r.json()["code"] == "AUDIO_NOT_FOUND"
