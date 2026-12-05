"""Phase 3 & 3b Correctness, Security, SSRF, Dual-Bucket Storage & Clinical AI Tests."""
from __future__ import annotations

import asyncio
import os
import sys

import httpx
import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"
os.environ["MEDASSIST_JWT_SECRET"] = "test_jwt_secret_at_least_48_characters_long_123456"

from clients import knowledge_client, ollama_client, storage_client, tts_engine  # noqa: E402
from core.auth_utils import create_access_token  # noqa: E402
from core.errors import AppError  # noqa: E402
from core.safe_http import validate_safe_url  # noqa: E402
from main import app  # noqa: E402
from repositories.store import reset_memory_store  # noqa: E402
from services import knowledge_service  # noqa: E402

client = TestClient(app)


def bearer(role: str, sub: str, patient_id: str | None = None, doctor_id: str | None = None) -> dict[str, str]:
    return {
        "Authorization": f"Bearer {create_access_token({'sub': sub, 'role': role, 'patient_id': patient_id, 'doctor_id': doctor_id})}"
    }


PAT_1 = bearer("patient", "usr_pat_001", patient_id="pat_001")
PAT_2 = bearer("patient", "usr_pat_002", patient_id="pat_002")
DOCTOR = bearer("doctor", "usr_doc_003", doctor_id="doc_003")


@pytest.fixture(autouse=True)
def clean(monkeypatch):
    reset_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.setenv("MEDASSIST_TTS_MODE", "local")
    monkeypatch.setenv("MEDASSIST_ENV", "local")
    monkeypatch.delenv("MEDASSIST_KNOWLEDGE_MODE", raising=False)
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR", raising=False)
    monkeypatch.delenv("MEDASSIST_TTS_FORCE_DOWN", raising=False)


def test_global_search_works_for_doctor_without_typeerror():
    res = client.get("/api/search?q=أحمد", headers=DOCTOR)
    assert res.status_code == 200
    body = res.json()
    assert isinstance(body["patients"], list)
    assert len(body["patients"]) >= 1
    assert body["patients"][0]["patient_id"] == "pat_001"


def test_tts_google_error_helper_has_no_nameerror_and_prod_blocks_local_tts(monkeypatch):
    errors: list[str] = []
    monkeypatch.setattr(tts_engine.shutil, "which", lambda name: "ffmpeg" if name == "ffmpeg" else None)

    def boom(*a, **kw):
        raise RuntimeError("network error")

    monkeypatch.setattr(tts_engine, "_synthesize_google_tts_chunk", boom)
    res = tts_engine._synthesize_bilingual_google_tts("Hello world", "en", 1.0, errors=errors)
    assert res is None
    assert errors and "Google TTS:" in errors[0]

    monkeypatch.setenv("MEDASSIST_ENV", "production")
    with pytest.raises(AppError) as exc:
        tts_engine.synthesize_speech("Hello", "en")
    assert exc.value.status_code == 503


def test_audio_route_requires_auth_and_patient_ownership():
    ra = client.post(
        "/api/patients/pat_001/readaloud",
        headers=PAT_1,
        json={"language": "ar", "speed": 1.0},
    )
    assert ra.status_code == 200
    audio_url = ra.json()["audio_url"]
    assert "/api/audio/readaloud_pat_001_" in audio_url
    filename = audio_url.rsplit("/", 1)[-1]

    # Public static /audio/ mount no longer exists (blocked by auth & 404 even when signed in)
    assert client.get(f"/audio/{filename}").status_code == 401
    assert client.get(f"/audio/{filename}", headers=PAT_1).status_code == 404
    # Unauthenticated /api/audio returns 401
    assert client.get(f"/api/audio/{filename}").status_code == 401
    # Patient 2 cannot read Patient 1's read-aloud audio (403)
    assert client.get(f"/api/audio/{filename}", headers=PAT_2).status_code == 403
    # Patient 1 and Doctor succeed
    own = client.get(f"/api/audio/{filename}", headers=PAT_1)
    assert own.status_code == 200
    assert own.content.startswith(b"RIFF")
    assert client.get(f"/api/audio/{filename}", headers=DOCTOR).status_code == 200


def test_auto_embeddings_fail_loudly_instead_of_fake_vectors(monkeypatch):
    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    real_async = httpx.AsyncClient
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_async(
            transport=httpx.MockTransport(lambda req: (_ for _ in ()).throw(httpx.ConnectError("down"))),
            **kw,
        ),
    )
    with pytest.raises(AppError) as exc:
        asyncio.run(ollama_client.generate_embeddings_vectors(["HbA1c reference range"]))
    assert exc.value.code == "AI_UNAVAILABLE"


def test_ssrf_guard_rejects_private_and_metadata_urls(monkeypatch):
    for bad in (
        "http://127.0.0.1:8000/secret",
        "http://169.254.169.254/latest/meta-data/",
        "http://localhost:5432/db",
        "file:///etc/passwd",
        "http://10.0.0.5/internal.pdf",
    ):
        with pytest.raises(AppError):
            validate_safe_url(bad)

    monkeypatch.setenv("MEDASSIST_ENV", "production")
    with pytest.raises(AppError):
        validate_safe_url("http://apps.who.int/doc.pdf")


def test_dual_bucket_storage_isolates_phi_from_public_urls(monkeypatch):
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", "https://proj.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "sb_secret")
    monkeypatch.setenv("SUPABASE_PHI_BUCKET", "medassist-phi")
    monkeypatch.setenv("SUPABASE_PUBLIC_BUCKET", "medassist-public")

    seen_urls: list[str] = []
    real_async = httpx.AsyncClient

    def handler(req: httpx.Request) -> httpx.Response:
        seen_urls.append(str(req.url))
        return httpx.Response(200, json={"Key": "ok"})

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_async(transport=httpx.MockTransport(handler), **kw),
    )

    phi_res = asyncio.run(storage_client.upload_object("documents/pat_001/lab.pdf", b"%PDF-1.4", "application/pdf"))
    pub_res = asyncio.run(storage_client.upload_object("knowledge/images/img.svg", b"<svg/>", "image/svg+xml"))

    assert phi_res["bucket"] == "medassist-phi"
    assert "/api/files/raw/documents/pat_001/lab.pdf" in phi_res["public_url"]
    assert "/public/" not in phi_res["public_url"]
    assert pub_res["bucket"] == "medassist-public"
    assert pub_res["public_url"] == "https://proj.supabase.co/storage/v1/object/public/medassist-public/knowledge/images/img.svg"


def test_knowledge_client_calls_inprocess_service_by_default(monkeypatch):
    knowledge_client.set_search_override(None)
    monkeypatch.setattr(
        knowledge_service,
        "search",
        lambda payload: {
            "answerable": True,
            "results": [
                {
                    "chunk_id": "chunk_001",
                    "text": "HbA1c measures average blood glucose over 2-3 months.",
                    "score": 0.91,
                    "source": {
                        "document_id": "kdoc_0001",
                        "title": "WHO Diabetes Guide",
                        "organization": "WHO",
                        "year": 2024,
                        "page": 12,
                        "topic": "diabetes",
                        "url": None,
                    },
                }
            ],
        },
    )
    items = asyncio.run(knowledge_client.search("HbA1c", "en", top_k=3))
    assert len(items) == 1
    assert items[0]["chunk_id"] == "chunk_001"
    assert items[0]["source"]["organization"] == "WHO"


def test_clinical_ai_pure_python_endpoints_with_mocked_llm(monkeypatch):
    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.setenv("LLM_API_KEY", "test_groq_key")
    monkeypatch.setenv("MODEL_NAME", "openai/gpt-oss-120b")

    real_async = httpx.AsyncClient
    import json as _json

    def handler(req: httpx.Request) -> httpx.Response:
        body = _json.loads(req.read().decode("utf-8"))
        user_msg = body["messages"][1]["content"]
        if "rough_notes" in user_msg:
            content = _json.dumps(
                {
                    "complaint": "Fever for 2 days",
                    "history": "Fever for 2 days",
                    "vitals": "not available in the provided record",
                    "assessment": "not available in the provided record",
                    "plan": "not available in the provided record",
                }
            )
        elif "missing_fields" in body["messages"][0]["content"] or "Deterministic missing fields" in user_msg:
            content = _json.dumps(
                {
                    "missing_fields": ["severity", "medications", "allergies"],
                    "questions": ["How severe?", "Any meds?", "Any allergies?"],
                    "is_complete": False,
                }
            )
        else:
            content = _json.dumps(
                {
                    "symptoms": [{"symptom": "Fever", "duration": "2 days", "severity": None, "pattern": None}],
                    "missing_information": ["severity"],
                    "questions": ["How severe is the fever?"],
                    "requires_clinician_review": True,
                }
            )
        return httpx.Response(200, json={"choices": [{"message": {"content": content}}]})

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_async(transport=httpx.MockTransport(handler), **kw),
    )

    ext = client.post(
        "/api/symptoms/extract",
        headers=PAT_1,
        json={"patient_id": "pat_001", "text": "Fever for 2 days", "language": "en"},
    )
    assert ext.status_code == 200
    assert ext.json()["symptoms"][0]["symptom"] == "Fever"
    assert ext.json()["requires_clinician_review"] is True

    note = client.post(
        "/api/notes/generate",
        headers=DOCTOR,
        json={"patient_id": "pat_001", "raw_notes": "Fever for 2 days", "language": "en"},
    )
    assert note.status_code == 200
    assert note.json()["model"] == "openai/gpt-oss-120b"
    assert note.json()["draft"]["complaint"] == "Fever for 2 days"

    miss = client.post(
        "/api/missing-info",
        headers=PAT_1,
        json={"patient_id": "pat_001", "text": "Started 2 days ago", "language": "en"},
    )
    assert miss.status_code == 200
    assert miss.json()["is_complete"] is False


def test_transcribe_blocks_ssrf_and_calls_stt_in_auto_mode(monkeypatch):
    ssrf = client.post(
        "/api/transcribe",
        headers=PAT_1,
        json={"audio_url": "http://169.254.169.254/latest/meta-data/", "language": "en"},
    )
    assert ssrf.status_code == 400

    # Audio upload + transcribe via audio_id in auto mode with mocked Groq Whisper
    up = client.post(
        "/api/audio/upload",
        headers=PAT_1,
        files={"file": ("voice.wav", b"RIFF0000WAVE", "audio/wav")},
    )
    assert up.status_code == 201
    audio_id = up.json()["audio_id"]

    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.setenv("LLM_API_KEY", "test_groq_key")
    real_async = httpx.AsyncClient

    def stt_handler(req: httpx.Request) -> httpx.Response:
        assert str(req.url).endswith("/audio/transcriptions")
        return httpx.Response(200, json={"text": "Mild cough since yesterday", "duration": 2.4})

    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kw: real_async(transport=httpx.MockTransport(stt_handler), **kw),
    )
    tr = client.post(
        "/api/transcribe",
        headers=PAT_1,
        json={"audio_id": audio_id, "language": "en"},
    )
    assert tr.status_code == 200
    assert tr.json()["transcript"] == "Mild cough since yesterday"
