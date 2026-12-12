import os
import sys
import pytest
from fastapi.testclient import TestClient

# Ensure gateway package root is importable
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"
os.environ["MEDASSIST_TTS_MODE"] = "local"
os.environ["MEDASSIST_WEBHOOK_KEY"] = "dev_local_gateway_key_secret_123"

from core.auth_utils import create_access_token  # noqa: E402
from main import app  # noqa: E402
from clients.tts_engine import (  # noqa: E402
    _split_natural_sentences,
    format_bilingual_medicine_transcript,
    rank_gemini_tts_models,
    split_bilingual_speech_segments,
    strip_arabic_medicine_gloss_for_speech,
)
from repositories.store import reset_memory_store  # noqa: E402
from routes.patients import build_deidentified_clinical_prompt  # noqa: E402

AUTH_HEADERS = {
    "Authorization": f"Bearer {create_access_token({'sub': 'usr_doc_003', 'role': 'doctor', 'doctor_id': 'doc_003'})}"
}


@pytest.fixture(autouse=True)
def clean_state(monkeypatch):
    reset_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.setenv("MEDASSIST_TTS_MODE", "local")
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR", raising=False)
    monkeypatch.delenv("MEDASSIST_TTS_FORCE_DOWN", raising=False)


client = TestClient(app)


def test_health_is_public():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_missing_or_wrong_api_key_returns_401():
    res_no_key = client.get("/api/patients")
    assert res_no_key.status_code == 401
    assert res_no_key.json()["code"] == "UNAUTHORIZED"

    res_bad_key = client.get("/api/patients", headers={"X-MedAssist-Key": "wrong_key"})
    assert res_bad_key.status_code == 401
    assert res_bad_key.json()["code"] == "UNAUTHORIZED"

    res_bare_service_key = client.get("/api/patients", headers={"X-MedAssist-Key": "dev_local_gateway_key_secret_123"})
    assert res_bare_service_key.status_code == 401
    assert res_bare_service_key.json()["code"] == "UNAUTHORIZED"


def test_validation_error_returns_400_invalid_input_not_422():
    res = client.post("/api/patients", json={}, headers=AUTH_HEADERS)
    assert res.status_code == 400
    body = res.json()
    assert body["code"] == "INVALID_INPUT"
    assert "error" in body


def test_p1_and_p2_patient_registration_and_retrieval():
    reg_res = client.post(
        "/api/patients",
        headers=AUTH_HEADERS,
        json={
            "full_name": "Synthetic Patient Four",
            "date_of_birth": "1990-07-12",
            "gender": "female",
            "phone": "+201001112233",
            "language": "ar",
        },
    )
    assert reg_res.status_code == 201
    created = reg_res.json()
    assert created["patient_id"].startswith("pat_")
    assert created["full_name"] == "Synthetic Patient Four"

    get_res = client.get(f"/api/patients/{created['patient_id']}", headers=AUTH_HEADERS)
    assert get_res.status_code == 200
    detail = get_res.json()
    assert detail["patient_id"] == created["patient_id"]
    assert "medical_history" in detail
    assert "medications" in detail
    assert "visits" in detail


def test_p2_unknown_patient_returns_404():
    res = client.get("/api/patients/pat_999999", headers=AUTH_HEADERS)
    assert res.status_code == 404
    assert res.json()["code"] == "PATIENT_NOT_FOUND"


def test_p3_deidentified_prompt_never_leaks_name_or_phone():
    pat_res = client.get("/api/patients/pat_001", headers=AUTH_HEADERS).json()
    prompt = build_deidentified_clinical_prompt(pat_res, "ar")
    assert "pat_001" in prompt
    assert pat_res["full_name"] not in prompt
    assert pat_res["phone"] not in prompt
    assert pat_res["email"] not in prompt


def test_p3_s4_p4_summary_approval_gate_and_readaloud_flow():
    # 1. Generate a new summary for pat_003 (created as 'draft')
    sum_res = client.post(
        "/api/patients/pat_003/summary",
        headers=AUTH_HEADERS,
        json={"language": "ar"},
    )
    assert sum_res.status_code == 201
    summary_doc = sum_res.json()
    assert summary_doc["approval_status"] == "draft"
    summary_id = summary_doc["summary_id"]

    # 2. Attempt read-aloud BEFORE doctor approval -> must fail with 403 CONTENT_NOT_APPROVED
    blocked_res = client.post(
        "/api/patients/pat_003/readaloud",
        headers=AUTH_HEADERS,
        json={"language": "ar", "speed": 1.0},
    )
    assert blocked_res.status_code == 403
    assert blocked_res.json()["code"] == "CONTENT_NOT_APPROVED"

    # 3. Doctor approves the draft summary via S4 /api/approvals
    app_res = client.post(
        "/api/approvals",
        headers=AUTH_HEADERS,
        json={
            "entity_type": "patient_summary",
            "entity_id": summary_id,
            "decision": "approve",
            "reviewer_id": "doc_003",
            "edited_fields": None,
            "reason": None,
        },
    )
    assert app_res.status_code == 200
    assert app_res.json()["review_status"] == "approved"

    # 4. Duplicate approval attempt -> must return 409 ALREADY_REVIEWED
    dup_res = client.post(
        "/api/approvals",
        headers=AUTH_HEADERS,
        json={
            "entity_type": "patient_summary",
            "entity_id": summary_id,
            "decision": "approve",
            "reviewer_id": "doc_003",
            "edited_fields": None,
            "reason": None,
        },
    )
    assert dup_res.status_code == 409
    assert dup_res.json()["code"] == "ALREADY_REVIEWED"

    # 5. Now read-aloud succeeds with section start_second offsets and playable WAV audio
    ra_res = client.post(
        "/api/patients/pat_003/readaloud",
        headers=AUTH_HEADERS,
        json={"language": "ar", "speed": 1.25},
    )
    assert ra_res.status_code == 200
    ra_body = ra_res.json()
    assert ra_body["audio_url"].endswith(".wav")
    assert ra_body["duration_seconds"] > 0
    assert len(ra_body["sections"]) >= 2
    assert ra_body["sections"][0]["start_second"] == 0.0
    assert ra_body["sections"][1]["start_second"] > 0.0
    assert len(ra_body["transcript"]) > 10


def test_s1_tts_and_s2_llm_and_s3_embed_and_s5_audit(monkeypatch):
    # S1 TTS
    tts_res = client.post(
        "/api/tts",
        headers=AUTH_HEADERS,
        json={"text": "Take your evening medication with water.", "language": "en", "voice": None, "speed": 1.0},
    )
    assert tts_res.status_code == 200
    assert tts_res.json()["characters"] == 40

    # S2 LLM auto-writes audit record
    llm_res = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "appointments-parse-intent",
            "prompt_version": "intent_v1",
            "system_prompt": "Extract dates. Output JSON only.",
            "user_prompt": "Today is 2026-11-04. Text: next week morning",
            "response_schema": {
                "type": "object",
                "properties": {
                    "date_from": {"type": "string"},
                    "date_to": {"type": "string"},
                    "time_of_day": {"type": "string"},
                },
                "required": ["date_from", "date_to", "time_of_day"],
            },
            "temperature": 0.2,
        },
    )
    assert llm_res.status_code == 200
    assert llm_res.json()["output"]["time_of_day"] == "morning"

    # S2 LLM error simulation (503)
    monkeypatch.setenv("MEDASSIST_AI_FORCE_ERROR", "503")
    err_res = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "test",
            "prompt_version": "v1",
            "system_prompt": "sys",
            "user_prompt": "usr",
        },
    )
    assert err_res.status_code == 503
    assert err_res.json()["code"] == "AI_UNAVAILABLE"
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR")

    # S3 Embed
    emb_res = client.post(
        "/api/embed",
        headers=AUTH_HEADERS,
        json={"texts": ["First clinical passage", "Second clinical passage"]},
    )
    assert emb_res.status_code == 200
    assert emb_res.json()["dimensions"] == 768
    assert len(emb_res.json()["vectors"]) == 2


def test_p5_daily_doctor_briefing():
    res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=ar", headers=AUTH_HEADERS)
    assert res.status_code == 200
    body = res.json()
    assert body["doctor_id"] == "doc_003"
    assert body["appointments_count"] == 3
    assert body["audio_url"].endswith(".wav")
    assert len(body["agenda_items"]) == 3
    assert "Metformin HCl (ميتفورمين هيدروكلوريد)" in body["audio_transcript"]


def test_bilingual_medicine_transcript_and_speech_segmentation():
    instruction = "يرجى تناول Metformin HCl 500 mg مع الطعام و Lisinopril 10 mg صباحاً."
    transcript = format_bilingual_medicine_transcript(instruction)
    assert "Metformin HCl (ميتفورمين هيدروكلوريد)" in transcript
    assert "Lisinopril (ليسينوبريل)" in transcript
    # Idempotent
    assert format_bilingual_medicine_transcript(transcript) == transcript

    # Spoken audio strips Arabic medicine gloss so drug is spoken in English only
    speech_ready = strip_arabic_medicine_gloss_for_speech(transcript, "ar")
    assert "ميتفورمين هيدروكلوريد" not in speech_ready
    assert "ليسينوبريل" not in speech_ready
    assert "Metformin HCl" in speech_ready
    assert "مليجرام" in speech_ready

    segments = split_bilingual_speech_segments(transcript, "ar")
    assert any(lang == "ar" for lang, _ in segments)
    assert ("en", "Metformin HCl") in segments
    assert ("en", "Lisinopril") in segments


def test_gemini_tts_ranking_and_natural_sentence_pauses():
    ranked = rank_gemini_tts_models([
        "gemini-2.5-pro-preview-tts",
        "gemini-2.5-flash-lite-preview-tts",
        "gemini-2.5-flash-preview-tts",
    ])
    assert ranked[0] == "gemini-2.5-flash-preview-tts"
    assert ranked[1] == "gemini-2.5-pro-preview-tts"

    sentences = _split_natural_sentences("أهلاً بك. تناول Metformin HCl بجرعة 500 مليجرام! هل هناك أعراض؟")
    assert len(sentences) == 3


def test_gemini_tts_keeps_director_notes_out_of_spoken_transcript(monkeypatch, tmp_path):
    import base64
    import json
    import httpx
    from clients import tts_engine

    monkeypatch.setattr(tts_engine, "AUDIO_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(tts_engine, "_GEMINI_TTS_CANDIDATES_CACHE", {})
    monkeypatch.setattr(tts_engine, "_GEMINI_STYLE_UNSUPPORTED_MODELS", set())

    # 3.x models use speechMetadata.style; 2.5 models use systemInstruction; neither alters parts[0].text
    p3 = tts_engine._build_gemini_tts_payload("gemini-3.8-flash-tts", "مرحباً بكم", "Sulafat", "Warm tone")
    assert p3["contents"][0]["parts"][0]["text"] == "مرحباً بكم"
    assert p3["contents"][0]["parts"][0]["speechMetadata"] == {"style": "Warm tone"}
    assert "systemInstruction" not in p3

    p25 = tts_engine._build_gemini_tts_payload("gemini-2.5-flash-preview-tts", "مرحباً بكم", "Sulafat", "Warm tone")
    assert p25["contents"][0]["parts"][0]["text"] == "مرحباً بكم"
    assert "speechMetadata" not in p25["contents"][0]["parts"][0]
    assert p25["systemInstruction"] == {"parts": [{"text": "Warm tone"}]}

    # On 400 from style field, retries with plain transcript text (still never embedding director notes)
    seen_payloads = []
    fake_pcm = b"\x01\x00" * 100

    def fake_post(url, headers=None, json=None, timeout=None):  # noqa: A002
        seen_payloads.append(json)
        req = httpx.Request("POST", url)
        if len(seen_payloads) == 1:
            return httpx.Response(400, json={"error": {"message": "Developer instruction is not enabled"}}, request=req)
        return httpx.Response(
            200,
            request=req,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "inlineData": {
                                        "mimeType": "audio/L16;rate=22050",
                                        "data": base64.b64encode(fake_pcm).decode("ascii"),
                                    }
                                }
                            ]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(tts_engine, "_resolve_gemini_tts_candidates", lambda _k: ["gemini-2.5-flash-preview-tts"])
    monkeypatch.setattr(httpx, "post", fake_post)

    out = tts_engine._synthesize_gemini_tts("ضغط الدم الطبيعي.", "ar", 1.0)
    assert out == fake_pcm
    assert len(seen_payloads) == 2
    assert seen_payloads[0]["contents"][0]["parts"][0]["text"] == "ضغط الدم الطبيعي."
    assert "systemInstruction" in seen_payloads[0]
    assert seen_payloads[1]["contents"][0]["parts"][0]["text"] == "ضغط الدم الطبيعي."
    assert "systemInstruction" not in seen_payloads[1]
    assert not any("Egyptian Arabic" in json.dumps(p) for p in [seen_payloads[1]])


def test_s2_cloud_llm_uses_env_and_validates_schema(monkeypatch):
    import json
    import httpx

    calls = []
    real_async_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        calls.append((str(request.url), request.headers.get("authorization"), json.loads(request.read())))
        return httpx.Response(
            200,
            json={"choices": [{"message": {"content": '{"trend": "improving", "summary": "Feeling better."}'}}]},
        )

    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.setenv("LLM_API_KEY", "gsk_test_secret")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.groq.com/openai/v1")
    monkeypatch.setenv("MODEL_NAME", "openai/gpt-oss-120b")
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kwargs: real_async_client(transport=httpx.MockTransport(handler), **kwargs)
    )

    res = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "followups-reply",
            "prompt_version": "followup_v2",
            "system_prompt": "Summarize.",
            "user_prompt": "Patient feels better.",
            "response_schema": {
                "type": "object",
                "properties": {"trend": {"type": "string"}, "summary": {"type": "string"}},
                "required": ["trend", "summary"],
            },
            "temperature": 0.1,
        },
    )

    assert res.status_code == 200
    body = res.json()
    assert body["model"] == "openai/gpt-oss-120b"
    assert body["output"] == {"trend": "improving", "summary": "Feeling better."}
    assert calls[0][0] == "https://api.groq.com/openai/v1/chat/completions"
    assert calls[0][1] == "Bearer gsk_test_secret"
    assert calls[0][2]["response_format"]["type"] == "json_schema"


def test_s2_cloud_llm_retries_with_json_object_and_returns_502_on_invalid_schema(monkeypatch):
    import json
    import httpx

    modes_tried = []
    real_async_client = httpx.AsyncClient

    def handler(request: httpx.Request) -> httpx.Response:
        payload = json.loads(request.read())
        modes_tried.append(payload["response_format"]["type"])
        if len(modes_tried) == 1:
            return httpx.Response(400, json={"error": {"code": "invalid_request_error"}})
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"wrong_field": true}'}}]})

    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.setenv("LLM_API_KEY", "gsk_test_secret")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.groq.com/openai/v1")
    monkeypatch.setenv("MODEL_NAME", "qwen/qwen3-32b")
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kwargs: real_async_client(transport=httpx.MockTransport(handler), **kwargs)
    )

    res = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "followups-reply",
            "prompt_version": "followup_v2",
            "system_prompt": "Summarize.",
            "user_prompt": "Patient feels worse.",
            "response_schema": {
                "type": "object",
                "properties": {"trend": {"type": "string"}},
                "required": ["trend"],
            },
        },
    )

    assert modes_tried == ["json_schema", "json_object"]
    assert res.status_code == 502
    assert res.json()["code"] == "AI_INVALID_OUTPUT"


def test_s2_cloud_llm_returns_meaningful_503_errors_for_model_and_auth_failures(monkeypatch):
    import httpx

    real_async_client = httpx.AsyncClient
    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.setenv("LLM_API_KEY", "gsk_test_secret")
    monkeypatch.setenv("LLM_BASE_URL", "https://api.groq.com/openai/v1")

    monkeypatch.setenv("MODEL_NAME", "nonexistent/model")
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(
            transport=httpx.MockTransport(lambda req: httpx.Response(404, json={"error": {"code": "model_not_found"}})),
            **kwargs,
        ),
    )
    res_404 = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "appointments-parse-intent",
            "prompt_version": "intent_v6",
            "system_prompt": "Parse.",
            "user_prompt": "tomorrow",
        },
    )
    assert res_404.status_code == 503
    assert res_404.json()["code"] == "AI_UNAVAILABLE"
    assert "nonexistent/model" in res_404.json()["error"]
    assert "check MODEL_NAME" in res_404.json()["error"]

    monkeypatch.setenv("MODEL_NAME", "openai/gpt-oss-120b")
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(
            transport=httpx.MockTransport(lambda req: httpx.Response(401, json={"error": {"code": "invalid_api_key"}})),
            **kwargs,
        ),
    )
    res_401 = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "appointments-parse-intent",
            "prompt_version": "intent_v6",
            "system_prompt": "Parse.",
            "user_prompt": "tomorrow",
        },
    )
    assert res_401.status_code == 503
    assert "check LLM_API_KEY" in res_401.json()["error"]


def test_s2_auto_mode_missing_key_raises_instead_of_silent_fallback(monkeypatch):
    import httpx

    real_async_client = httpx.AsyncClient
    monkeypatch.setenv("MEDASSIST_AI_MODE", "auto")
    monkeypatch.delenv("LLM_API_KEY", raising=False)
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(
        httpx,
        "AsyncClient",
        lambda **kwargs: real_async_client(
            transport=httpx.MockTransport(lambda req: (_ for _ in ()).throw(httpx.ConnectError("refused"))),
            **kwargs,
        ),
    )

    res = client.post(
        "/api/llm",
        headers=AUTH_HEADERS,
        json={
            "workflow_id": "appointments-parse-intent",
            "prompt_version": "intent_v6",
            "system_prompt": "Parse.",
            "user_prompt": "tomorrow",
        },
    )
    assert res.status_code == 503
    assert res.json()["code"] == "AI_UNAVAILABLE"
    assert "LLM_API_KEY" in res.json()["error"]


def test_s1_auto_mode_raises_503_instead_of_silent_noise_when_providers_fail(monkeypatch):
    from clients import tts_engine

    monkeypatch.setenv("MEDASSIST_TTS_MODE", "auto")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.delenv("GOOGLE_API_KEY", raising=False)
    monkeypatch.delenv("OPENAI_API_KEY", raising=False)
    monkeypatch.setattr(tts_engine, "_synthesize_edge_neural_tts", lambda *a, **kw: None)

    res = client.post(
        "/api/tts",
        headers=AUTH_HEADERS,
        json={"text": "Hello patient", "language": "en", "voice": None, "speed": 1.0},
    )
    assert res.status_code == 503
    assert res.json()["code"] == "TTS_UNAVAILABLE"
    assert "GEMINI_API_KEY" in res.json()["error"]


def test_p3_prompt_includes_labs_and_symptoms_without_leaking_phi():
    pat_res = client.get("/api/patients/pat_001", headers=AUTH_HEADERS).json()
    prompt = build_deidentified_clinical_prompt(
        pat_res,
        "ar",
        clinical_context={
            "observations": [{"test_name": "HbA1c", "value": 7.1, "unit": "%", "flag": "high"}],
            "symptoms": [{"raw_text": "Mild dizziness in the morning"}],
        },
    )
    assert "HbA1c: 7.1 % (flag: high)" in prompt
    assert "Mild dizziness in the morning" in prompt
    assert pat_res["full_name"] not in prompt
    assert pat_res["phone"] not in prompt
    assert pat_res["email"] not in prompt


def test_p5_briefing_filters_today_scopes_pending_and_keeps_ar_en_cache():
    from core.time import now_cairo_iso
    from repositories.store import _MEM_STORE

    # Add a past-date booked appointment (must be excluded) and a today-date booked appointment (must be included)
    _MEM_STORE["appointments"].append(
        {
            "appointment_id": "apt_past",
            "patient_id": "pat_001",
            "patient_name": "أحمد محمد التجريبي",
            "doctor_id": "doc_003",
            "start_at": "2025-01-01T09:00:00+02:00",
            "reason_text": "Old visit",
            "status": "booked",
        }
    )
    _MEM_STORE["appointments"].append(
        {
            "appointment_id": "apt_today_live",
            "patient_id": "pat_001",
            "patient_name": "أحمد محمد التجريبي",
            "doctor_id": "doc_003",
            "start_at": now_cairo_iso(),
            "reason_text": "Today follow-up check",
            "status": "booked",
        }
    )
    # Add an unrelated patient's draft (must NOT inflate doc_003's pending count)
    _MEM_STORE["summaries"]["sum_other_doc_draft"] = {
        "summary_id": "sum_other_doc_draft",
        "patient_id": "pat_other_999",
        "language": "ar",
        "summary": "Other doctor draft",
        "sections": [],
        "model": "test",
        "prompt_version": "summary_v1",
        "approval_status": "draft",
        "reviewed_by": None,
        "reviewed_at": None,
        "created_at": "2026-11-10T09:15:00+02:00",
    }

    ar_res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=ar", headers=AUTH_HEADERS)
    assert ar_res.status_code == 200
    ar_body = ar_res.json()
    ids = {a["appointment_id"] for a in ar_body["agenda_items"]}
    assert "apt_past" not in ids
    assert "apt_today_live" in ids
    assert ar_body["appointments_count"] == 4
    assert ar_body["pending_approvals_count"] == 2  # pat_002 ar + en drafts only
    today_item = next(a for a in ar_body["agenda_items"] if a["appointment_id"] == "apt_today_live")
    assert ":" in today_item["time"]
    assert today_item["reason"] == "Today follow-up check"

    # Generate EN briefing — must not clobber AR cache or zero counts on cached read
    en_res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=en", headers=AUTH_HEADERS)
    assert en_res.status_code == 200
    assert en_res.json()["language"] == "en"

    # Approve one of doc_003's drafts -> cached AR briefing reflects live pending count = 1
    app_res = client.post(
        "/api/approvals",
        headers=AUTH_HEADERS,
        json={
            "entity_type": "patient_summary",
            "entity_id": "sum_pat_002_ar",
            "decision": "approve",
            "reviewer_id": "doc_003",
            "edited_fields": None,
            "reason": None,
        },
    )
    assert app_res.status_code == 200

    ar_cached = client.get("/api/doctor/briefing?doctor_id=doc_003&language=ar", headers=AUTH_HEADERS)
    assert ar_cached.status_code == 200
    assert ar_cached.json()["language"] == "ar"
    assert ar_cached.json()["pending_approvals_count"] == 1
    assert ar_cached.json()["audio_duration_seconds"] > 0


def test_p5_briefing_uses_llm_output_when_available(monkeypatch):
    from routes import briefing as briefing_route

    async def fake_llm(**kwargs):
        return {
            "output": "صباح الخير د. طارق. ملخص اليوم جاهز مع خطة Metformin HCl.",
            "model": "openai/gpt-oss-120b",
            "prompt_version": "briefing_v1",
            "latency_ms": 42,
        }

    monkeypatch.setattr(briefing_route, "generate_llm_completion", fake_llm)
    res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=ar&refresh=true", headers=AUTH_HEADERS)
    assert res.status_code == 200
    body = res.json()
    assert body["summary"] == "صباح الخير د. طارق. ملخص اليوم جاهز مع خطة Metformin HCl."
    assert "Metformin HCl (ميتفورمين هيدروكلوريد)" in body["audio_transcript"]


def test_p2_doctor_adds_history_medication_visit_feeding_summary():
    # Register a fresh patient with zero records
    reg = client.post(
        "/api/patients",
        headers=AUTH_HEADERS,
        json={"full_name": "Fresh Clinical Patient", "date_of_birth": "1991-02-14", "gender": "male", "language": "ar"},
    )
    assert reg.status_code == 201
    pid = reg.json()["patient_id"]

    # Add condition, medication, and visit as doctor
    h_res = client.post(
        f"/api/patients/{pid}/history",
        headers=AUTH_HEADERS,
        json={"condition": "Type 2 Diabetes", "diagnosed_on": "2024-01-10", "status": "active", "notes": "Diet + oral therapy"},
    )
    assert h_res.status_code == 201
    m_res = client.post(
        f"/api/patients/{pid}/medications",
        headers=AUTH_HEADERS,
        json={"name": "Metformin HCl", "dose": "500 mg", "frequency": "twice daily", "instructions": "With meals"},
    )
    assert m_res.status_code == 201
    v_res = client.post(
        f"/api/patients/{pid}/visits",
        headers=AUTH_HEADERS,
        json={"reason": "Quarterly diabetes check", "summary_text": "Fasting glucose improved", "doctor_id": "doc_003"},
    )
    assert v_res.status_code == 201
    assert v_res.json()["visit_id"].startswith("vis_")

    # Retrieve updated chart
    detail = client.get(f"/api/patients/{pid}", headers=AUTH_HEADERS).json()
    assert detail["medical_history"][0]["condition"] == "Type 2 Diabetes"
    assert detail["medications"][0]["name"] == "Metformin HCl"
    assert detail["visits"][0]["reason"] == "Quarterly diabetes check"

    # Summary now reflects the added clinical data
    sum_res = client.post(f"/api/patients/{pid}/summary", headers=AUTH_HEADERS, json={"language": "ar"})
    assert sum_res.status_code == 201
    assert "Type 2 Diabetes" in sum_res.json()["summary"]

    # Validation check: invalid date on history -> 400 INVALID_INPUT
    bad = client.post(
        f"/api/patients/{pid}/history",
        headers=AUTH_HEADERS,
        json={"condition": "Asthma", "diagnosed_on": "not-a-date", "status": "active"},
    )
    assert bad.status_code == 400
    assert bad.json()["code"] == "INVALID_INPUT"

    # Update & delete history, medication, and visit
    hid = h_res.json()["id"]
    mid = m_res.json()["id"]
    vid = v_res.json()["visit_id"]

    uh = client.put(
        f"/api/patients/{pid}/history/{hid}",
        headers=AUTH_HEADERS,
        json={"condition": "Type 2 Diabetes (Controlled)", "status": "managed"},
    )
    assert uh.status_code == 200
    assert uh.json()["status"] == "managed"

    um = client.put(
        f"/api/patients/{pid}/medications/{mid}",
        headers=AUTH_HEADERS,
        json={"name": "Metformin HCl", "dose": "850 mg", "frequency": "once daily"},
    )
    assert um.status_code == 200
    assert um.json()["dose"] == "850 mg"

    uv = client.put(
        f"/api/patients/{pid}/visits/{vid}",
        headers=AUTH_HEADERS,
        json={"reason": "Updated checkup", "summary_text": "All stable"},
    )
    assert uv.status_code == 200
    assert uv.json()["reason"] == "Updated checkup"

    assert client.delete(f"/api/patients/{pid}/history/{hid}", headers=AUTH_HEADERS).status_code == 200
    assert client.delete(f"/api/patients/{pid}/medications/{mid}", headers=AUTH_HEADERS).status_code == 200
    assert client.delete(f"/api/patients/{pid}/visits/{vid}", headers=AUTH_HEADERS).status_code == 200

    # Deleted items return 404 on repeat delete and are gone from patient chart
    assert client.delete(f"/api/patients/{pid}/history/{hid}", headers=AUTH_HEADERS).status_code == 404
    after = client.get(f"/api/patients/{pid}", headers=AUTH_HEADERS).json()
    assert after["medical_history"] == []
    assert after["medications"] == []
    assert after["visits"] == []


def test_p5_briefing_strips_markdown_from_llm_output(monkeypatch):
    from routes import briefing as briefing_route

    async def fake_markdown_llm(**kwargs):
        return {
            "output": (
                "***Morning Briefing — Dr. Tarek Mansour (doc_003)**\n\n"
                "- **Specialty:** General Internal Medicine\n"
                "- **Appointments today:** 1\n"
                "### Priority note\n"
                "- Review `Metformin` dose."
            ),
            "model": "openai/gpt-oss-120b",
            "prompt_version": "briefing_v1",
            "latency_ms": 21,
        }

    monkeypatch.setattr(briefing_route, "generate_llm_completion", fake_markdown_llm)
    res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=en&refresh=true", headers=AUTH_HEADERS)
    assert res.status_code == 200
    body = res.json()
    for field in (body["summary"], body["audio_transcript"]):
        assert "*" not in field
        assert "#" not in field
        assert "`" not in field
    assert "Morning Briefing — Dr. Tarek Mansour (doc_003)" in body["summary"]
    assert "Specialty: General Internal Medicine" in body["summary"]
    assert "Review Metformin dose." in body["summary"]


def test_p5_briefing_regenerates_missing_cached_audio(monkeypatch):
    from routes import briefing as briefing_route

    # Seed cache first with refresh=true
    seeded = client.get("/api/doctor/briefing?doctor_id=doc_003&language=en&refresh=true", headers=AUTH_HEADERS)
    assert seeded.status_code == 200
    old_audio_url = seeded.json()["audio_url"]

    calls = {"synth": 0}

    async def fake_missing(_audio_url):
        return False

    def fake_synth(text: str, language: str = "ar", speed: float = 1.0):
        calls["synth"] += 1
        return {
            "audio_url": "/api/audio/tts_regenerated_test.wav",
            "duration_seconds": 19,
            "voice": "en-US-JennyNeural",
            "provider": "test-tts",
            "cached": False,
        }

    monkeypatch.setattr(briefing_route, "audio_file_exists", fake_missing)
    monkeypatch.setattr(briefing_route, "synthesize_speech", fake_synth)

    # Cached GET without refresh=true should detect missing audio and regenerate it
    res = client.get("/api/doctor/briefing?doctor_id=doc_003&language=en", headers=AUTH_HEADERS)
    assert res.status_code == 200
    body = res.json()
    assert calls["synth"] == 1
    assert body["audio_url"] == "/api/audio/tts_regenerated_test.wav"
    assert body["audio_url"] != old_audio_url


def test_storage_client_falls_back_to_default_bucket_on_phi_404(monkeypatch):
    import asyncio
    import httpx
    from clients import storage_client

    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "supabase")
    monkeypatch.setenv("SUPABASE_URL", "https://example.supabase.co")
    monkeypatch.setenv("SUPABASE_SERVICE_ROLE_KEY", "test-service-key")
    monkeypatch.setenv("SUPABASE_PHI_BUCKET", "medassist-phi")
    monkeypatch.setenv("SUPABASE_STORAGE_BUCKET", "medassist-files")

    seen_urls: list[str] = []

    class FakeAsyncClient:
        def __init__(self, *args, **kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, exc_type, exc, tb):
            return False

        async def post(self, url, content=None, headers=None):
            seen_urls.append(url)
            if "/medassist-phi/" in url:
                return httpx.Response(404, json={"error": "Bucket not found"})
            return httpx.Response(200, json={"Key": "medassist-files/audio/tts/test.wav"})

        async def get(self, url, headers=None):
            seen_urls.append(url)
            if "/medassist-phi/" in url:
                return httpx.Response(404, json={"error": "Bucket not found"})
            return httpx.Response(200, content=b"RIFFtest", headers={"content-type": "audio/wav"})

    monkeypatch.setattr(storage_client.httpx, "AsyncClient", FakeAsyncClient)

    async def _exercise():
        up = await storage_client.upload_object("audio/tts/test.wav", b"RIFFtest", "audio/wav")
        raw, ctype = await storage_client.download_object("audio/tts/test.wav")
        return up, raw, ctype

    up, raw, ctype = asyncio.run(_exercise())
    assert up["storage_backend"] == "supabase"
    assert up["bucket"] == "medassist-files"
    assert raw == b"RIFFtest"
    assert ctype == "audio/wav"
    assert any("/object/medassist-phi/audio/tts/test.wav" in u for u in seen_urls)
    assert any("/object/medassist-files/audio/tts/test.wav" in u for u in seen_urls)


def test_gemini_tts_recovers_from_429_quota_500_style_and_wav(monkeypatch, tmp_path):
    import base64
    import io
    import wave
    import httpx
    from clients import tts_engine

    monkeypatch.setattr(tts_engine, "AUDIO_CACHE_DIR", str(tmp_path))
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setattr(tts_engine, "_GEMINI_TTS_CANDIDATES_CACHE", {})
    monkeypatch.setattr(tts_engine, "_GEMINI_STYLE_UNSUPPORTED_MODELS", set())

    # Build a valid 22050 Hz mono WAV payload to verify audio/wav extraction
    fake_pcm = b"\x02\x00" * 120
    wav_buf = io.BytesIO()
    with wave.open(wav_buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(22050)
        wf.writeframes(fake_pcm)
    wav_bytes = wav_buf.getvalue()

    calls = []

    def fake_post(url, headers=None, json=None, timeout=None):  # noqa: A002
        calls.append((url, "systemInstruction" in json or "speechMetadata" in (json["contents"][0]["parts"][0])))
        req = httpx.Request("POST", url)
        # Candidate 0-2 fail or hit quota; candidate 3 (index 3, beyond old [:3] slice) rejects style with 500 then returns WAV
        if "gemini-3.8-flash-tts" in url or "gemini-3.1-flash-tts-preview" in url or "gemini-3.8-flash-lite-tts" in url:
            return httpx.Response(429, json={"error": {"message": "Quota exceeded"}}, request=req)
        if "gemini-2.5-flash-preview-tts" in url and "systemInstruction" in json:
            return httpx.Response(500, json={"error": {"message": "Internal error"}}, request=req)
        return httpx.Response(
            200,
            request=req,
            json={
                "candidates": [
                    {
                        "content": {
                            "parts": [
                                {
                                    "inlineData": {
                                        "mimeType": "audio/wav",
                                        "data": base64.b64encode(wav_bytes).decode("ascii"),
                                    }
                                }
                            ]
                        }
                    }
                ]
            },
        )

    monkeypatch.setattr(
        tts_engine,
        "_resolve_gemini_tts_candidates",
        lambda _k: [
            "gemini-3.8-flash-tts",
            "gemini-3.8-flash-lite-tts",
            "gemini-3.1-flash-tts-preview",
            "gemini-2.5-flash-preview-tts",
        ],
    )
    monkeypatch.setattr(httpx, "post", fake_post)

    errs = []
    out = tts_engine._synthesize_gemini_tts("صباح الخير د. طارق.", "ar", 1.0, errors=errs)
    assert out == fake_pcm
    assert any("gemini-2.5-flash-preview-tts" in u for u, _ in calls)
    assert "gemini-2.5-flash-preview-tts" in tts_engine._GEMINI_STYLE_UNSUPPORTED_MODELS







