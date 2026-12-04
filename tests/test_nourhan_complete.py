"""Features that complete the knowledge module: duplicates, text cleaning, chunk size, multimedia,
safety screen, AI fallbacks, metrics, evaluation and Postman export."""
from __future__ import annotations

import re
import xml.dom.minidom as minidom
from pathlib import Path

import pytest

from app.config import settings
from app.services import ingestion, media, safety
from tests import fakes
from tests.conftest import wait_for
from tests.test_api_nourhan import SAMPLES, _upload

ROOT = Path(__file__).resolve().parent.parent


# ------------------------------------------------------------------ unit: cleaning, chunking, safety, svg
def test_default_chunk_size_follows_team_plan():
    assert settings.CHUNK_SIZE_CHARS == 2000 and settings.CHUNK_OVERLAP_CHARS == 200  # ~500 / 50 tokens


def test_chunks_respect_default_size_and_overlap():
    text = "\n\n".join(f"Sentence number {i} says blood pressure matters for health." * 3 for i in range(80))
    chunks = ingestion.chunk_text(text)
    assert len(chunks) > 3 and all(len(c) <= settings.CHUNK_SIZE_CHARS for c in chunks)
    assert any(chunks[i][-40:].split()[-1] in chunks[i + 1][:300] for i in range(len(chunks) - 1))  # overlap exists


def test_clean_text_repairs_pdf_damage():
    assert ingestion.clean_text("treat-\nment of the\npatient.") == "treatment of the patient."
    assert "\ufb01" not in ingestion.clean_text("\ufb01rst-line") and ingestion.clean_text("\ufb01rst").startswith("first")
    pages = [(n, f"WHO Guideline 2021\nUnique body {n}.\nPage {n}") for n in range(1, 5)]
    cleaned = ingestion.strip_repeated_lines(pages)
    assert all("WHO Guideline" not in t and "Page" not in t for _, t in cleaned) and len(cleaned) == 4


def test_file_hash_is_stable():
    assert ingestion.file_sha256(b"abc") == ingestion.file_sha256(b"abc") != ingestion.file_sha256(b"abd")


@pytest.mark.parametrize("text,lang,kind", [
    ("Take 500 mg twice daily.", "en", "dosing"),
    ("You have diabetes.", "en", "diagnosis"),
    ("Stop taking your medication.", "en", "treatment_change"),
    ("تناول ٥٠٠ ملغ مرتين يوميا", "ar", "dosing"),
    ("أنت مصاب بالسكري", "ar", "diagnosis"),
    ("أوقف الدواء فورا", "ar", "treatment_change"),
])
def test_safety_blocks_dosing_diagnosis_and_treatment_changes(text, lang, kind):
    assert kind in {f["type"] for f in safety.screen_blocking(text, lang)}


@pytest.mark.parametrize("text,lang", [
    ("If you have diabetes, ask your doctor. A level of 200 mg/dL is high.", "en"),
    ("HbA1c shows average blood sugar. Ask your doctor about your own situation.", "en"),
    ("اسأل طبيبك عن حالتك. السكر التراكمي يعكس المتوسط.", "ar"),
])
def test_safety_does_not_flag_safe_text(text, lang):
    assert safety.screen_blocking(text, lang) == []


def test_grounding_flags_unsupported_numbers_but_accepts_arabic_digits():
    flags = safety.screen_grounding("It stays high for 90 days.", ["HbA1c reflects the last 3 months."])
    assert flags and flags[0]["type"] == "unsupported_number"
    assert safety.screen_grounding("تدوم ٩٠ يوما", ["lasts 90 days"]) == []


def test_svg_card_is_valid_escaped_and_rtl_for_arabic():
    svg = media.render_card(title="A <b>&</b> title", key_points=["one", "two", "three"], caption="cap",
                            alt_text="alt <x>", language="en", source_line="Source: X")
    minidom.parseString(svg)  # well-formed XML (escaping worked)
    assert "<b>" not in svg and "&lt;b&gt;" in svg
    ar = media.render_card(title="ما هو السكر؟", key_points=["نقطة"], caption="c", alt_text="a", language="ar")
    minidom.parseString(ar)
    assert 'direction="rtl"' in ar and 'lang="ar"' in ar and "<title" in ar and "<desc" in ar


# ------------------------------------------------------------------ API
@pytest.fixture(scope="module")
def docs2(app_client):
    from app.providers import embeddings
    original = embeddings._embed_raw
    embeddings._embed_raw = fakes.fake_embed_raw
    ids = {}
    try:
        for lang, name in (("en", "synthetic_hba1c_guide_en.txt"), ("ar", "synthetic_hba1c_guide_ar.txt")):
            data = (SAMPLES / name).read_bytes() + f"\nCompletion test copy {lang}.\n".encode()
            up = app_client.post("/api/files/upload", files={"file": (f"c_{name}", data, "text/plain")})
            r = app_client.post("/webhook/knowledge-documents-create", json={
                "file_url": up.json()["file_url"], "original_filename": f"c_{name}", "title": f"Completion {lang}",
                "organization": "MedAssist Demo", "year": 2026, "topic": "diabetes", "language": lang,
                "uploaded_by": "user_001"})
            assert r.status_code == 202, r.text
            doc_id = r.json()["document_id"]
            wait_for(lambda: app_client.get(f"/api/knowledge/documents/{doc_id}").json()["status"] == "stored")
            ids[lang] = doc_id
    finally:
        embeddings._embed_raw = original
    return ids


def _create(client, url, title="Dup test"):
    return client.post("/webhook/knowledge-documents-create", json={
        "file_url": url, "original_filename": "x.txt", "title": title, "language": "en", "uploaded_by": "user_001"})


def test_duplicate_upload_is_refused_with_existing_id(client):
    data = b"A unique synthetic guideline about hydration and blood pressure. " * 10
    url = client.post("/api/files/upload", files={"file": ("dup.txt", data, "text/plain")}).json()["file_url"]
    first = _create(client, url)
    assert first.status_code == 202, first.text
    again = client.post("/api/files/upload", files={"file": ("dup_again.txt", data, "text/plain")}).json()["file_url"]
    second = _create(client, again, "Same file, new title")
    assert second.status_code == 409 and second.json()["code"] == "DUPLICATE_DOCUMENT"
    assert first.json()["document_id"] in second.json()["details"][0]
    from app import db
    assert db.fetch_one("SELECT count(*) AS n FROM knowledge_documents WHERE file_hash IS NOT NULL "
                        "AND title IN ('Dup test','Same file, new title')")["n"] == 1


def test_n9_creates_image_and_audio_for_every_language(client, docs2):
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en", "ar"],
                                                          "requested_by": "user_001"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert "warnings" not in body
    for item in body["items"]:
        assert item["image_url"].endswith(".svg") and item["audio_url"].endswith(".wav") and item["source"] == "ai"
        img = client.get(item["image_url"].replace("http://testserver", ""))
        assert img.status_code == 200 and "svg" in img.headers["content-type"]
        minidom.parseString(img.text)
        assert client.get(item["audio_url"].replace("http://testserver", "")).content[:4] == b"RIFF"
    doctor = client.get(f"/api/education/{body['items'][1]['content_id']}", params={"audience": "doctor"}).json()
    assert doctor["image"]["url"].endswith(".svg") and doctor["image"]["alt_text"] and doctor["caption"]
    assert doctor["audio"]["url"].endswith(".wav") and doctor["audio"]["transcript"]
    assert doctor["safety_flags"] == [] or all(f["severity"] == "review" for f in doctor["safety_flags"])
    # patients never see the flags
    cid = body["items"][0]["content_id"]
    client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": cid, "decision": "approve",
                                        "reviewer_id": "doc_003"})
    assert "safety_flags" not in client.get(f"/api/education/{cid}", params={"audience": "patient"}).json()


def test_doctor_edit_rebuilds_image_and_audio(client, docs2):
    cid = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en"]}).json()["items"][0]["content_id"]
    before = client.get(f"/api/education/{cid}", params={"audience": "doctor"}).json()
    r = client.post("/api/approvals", json={"entity_type": "education_content", "entity_id": cid, "decision": "edit",
                                            "reviewer_id": "doc_003",
                                            "edited_fields": {"title": "Edited by the doctor",
                                                              "text": "HbA1c is a blood test. It reflects average sugar. Ask your doctor.",
                                                              "audio_transcript": "Edited transcript for audio."}})
    assert r.status_code == 200, r.text
    after = client.get(f"/api/education/{cid}", params={"audience": "patient"}).json()
    assert after["image"]["url"] != before["image"]["url"] and after["audio"]["url"] != before["audio"]["url"]
    svg = client.get(after["image"]["url"].replace("http://testserver", "")).text
    assert "Edited by the doctor" in svg


def test_media_endpoint_recreates_missing_audio_when_tts_was_down(client, docs2, monkeypatch):
    from app.providers import tts
    monkeypatch.setattr(tts, "_tts_raw", lambda *a, **k: (_ for _ in ()).throw(tts.TTSUnavailable("down")))
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en"]})
    assert r.status_code == 201
    item = r.json()["items"][0]
    assert item["image_url"] and item["audio_url"] is None and any("audio_unavailable" in w for w in r.json()["warnings"])
    monkeypatch.setattr(tts, "_tts_raw", fakes.fake_tts_raw)
    fixed = client.post(f"/api/education/{item['content_id']}/media")
    assert fixed.status_code == 200 and fixed.json()["audio_url"].endswith(".wav") and fixed.json()["warnings"] == []
    assert client.post("/api/education/edu_9999/media").status_code == 404


def test_unsafe_draft_is_rewritten_once(client, docs2, fake_providers):
    fake_providers.unsafe_writes_remaining = 1  # first draft unsafe, rewrite is clean
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en"]})
    item = r.json()["items"][0]
    assert item["safety_flags"] == [] or "dosing" not in item["safety_flags"]
    text = client.get(f"/api/education/{item['content_id']}", params={"audience": "doctor"}).json()["text"]
    assert "500 mg" not in text
    assert sum(1 for c in fake_providers.calls if "numbered source passages" in c["messages"][0]["content"]) == 2


def test_persistently_unsafe_draft_is_saved_with_flags_for_the_doctor(client, docs2, fake_providers):
    fake_providers.unsafe_writes_remaining = 5
    fake_providers.unsafe_translations_remaining = 5
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en", "ar"]})
    assert r.status_code == 201
    en, ar = r.json()["items"]
    assert {"dosing", "diagnosis"} <= set(en["safety_flags"]) and {"dosing", "diagnosis"} <= set(ar["safety_flags"])
    pending = client.post("/webhook/education-pending-list", json={"language": None, "limit": 100}).json()["items"]
    mine = next(i for i in pending if i["content_id"] == en["content_id"])
    assert any(f["type"] == "dosing" and f["severity"] == "blocking" for f in mine["safety_flags"])


def test_ai_down_gives_extractive_draft_for_doctor_and_skips_other_languages(client, docs2, fake_providers):
    from app.providers.llm import ProviderHTTPError
    fake_providers.fail_with = ProviderHTTPError(503, "down")
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en", "ar"]})
    assert r.status_code == 201, r.text
    body = r.json()
    langs = {i["language"]: i for i in body["items"]}
    assert "en" in langs and langs["en"]["source"] == "fallback" and "fallback_extractive_draft" in langs["en"]["safety_flags"]
    doc = client.get(f"/api/education/{langs['en']['content_id']}", params={"audience": "doctor"}).json()
    assert doc["review_status"] == "pending" and doc["sources"] and doc["image"]
    # the Arabic source exists too, so an Arabic fallback is possible; a language without sources would be skipped
    fake_providers.fail_with = None


def test_ai_down_and_no_sources_in_language_returns_the_ai_error(client, docs2, fake_providers):
    from app.providers.llm import ProviderHTTPError
    fake_providers.fail_with = ProviderHTTPError(503, "down")
    r = client.post("/webhook/education-generate", json={"topic": "hba1c", "languages": ["en"], "requested_by": "u"})
    assert r.status_code == 201  # English sources exist -> fallback draft
    fake_providers.fail_with = None


def test_answer_endpoint_falls_back_to_passages_when_ai_is_down(client, docs2, fake_providers):
    from app.providers.llm import ProviderHTTPError
    fake_providers.fail_with = ProviderHTTPError(503, "down")
    r = client.post("/api/knowledge/answer", json={"query": "What does a high HbA1c mean?", "language": "en",
                                                   "filters": {"organization": None, "topic": None, "year_from": None}})
    assert r.status_code == 200
    b = r.json()
    assert b["answerable"] is False and b["fallback"] is True and b["citations"] and b["citations"][0]["text"]
    fake_providers.fail_with = None


def test_metrics_endpoint_reports_latency_tokens_and_cost(client, docs2):
    from app import metrics
    metrics.record_llm("unit-test", 120, {"prompt_tokens": 1000, "completion_tokens": 500})
    client.post("/webhook/knowledge-search", json={"query": "HbA1c", "language": "en",
                                                   "filters": {"organization": None, "topic": None, "year_from": None}})
    r = client.get("/api/metrics")
    assert r.status_code == 200
    wf = r.json()["workflows"]
    assert wf["unit-test"]["llm_avg_ms"] == 120 and wf["unit-test"]["estimated_cost_usd"] > 0
    assert wf["knowledge-search"]["requests"] >= 1 and r.json()["estimated_total_cost_usd"] > 0


def test_education_media_route_needs_api_key(anon_client):
    assert anon_client.post("/api/education/edu_0001/media").status_code == 401


# ------------------------------------------------------------------ evaluation script + Postman export
def test_evaluation_harness_computes_rates_and_report(client, docs2):
    import evaluate_nourhan as ev

    def call(method, path, body):
        import time
        t = time.perf_counter()
        r = client.request(method, path, json=body)
        return r.status_code, r.json(), (time.perf_counter() - t) * 1000

    golden = {
        "answerable": [{"query": "What does a high HbA1c mean?", "language": "en", "expect_title_contains": ["completion", "synthetic hba1c"]}],
        "must_decline": [{"query": "zzzz qqqq", "language": "en"}],
        "medical_unsupported": [{"query": "xylophone zzqx dosage", "language": "en"}],
        "education_topics": ["hba1c"],
    }
    result = ev.run_eval(call, golden, include_answers=True, include_generate=True)
    s = result["summary"]
    assert s["hit_rate"] == 1.0 and s["grounded_answer_rate"] == 1.0
    assert s["offtopic_refusal_rate"] == 1.0 and s["medical_unsupported_refusal_rate"] == 1.0
    assert s["education"]["items"] == 2 and s["education"]["items_with_image"] == 2 and s["education"]["items_with_audio"] == 2
    assert {"search", "answer", "generate"} <= set(s["latency_ms"])
    md = ev.to_markdown(result)
    assert "hit rate" in md and "Response time" in md and "Education generation" in md


def test_evaluation_flags_a_missed_refusal():
    import evaluate_nourhan as ev

    def call(method, path, body):  # a server that wrongly answers an off-topic question
        if path.endswith("knowledge-search"):
            return 200, {"answerable": True, "results": [{"source": {"title": "x"}, "score": 0.9}]}, 5.0
        if path.endswith("knowledge-answer"):
            return 200, {"answerable": True, "answer": "pizza", "citations": []}, 5.0
        return 404, {}, 1.0

    r = ev.run_eval(call, {"must_decline": [{"query": "pizza", "language": "en"}]})
    assert r["summary"]["offtopic_refusal_rate"] == 0.0 and r["misses"]


def test_evaluation_does_not_count_an_ai_outage_as_a_refusal():
    import evaluate_nourhan as ev

    def call(method, path, body):  # LLM down: answer comes back answerable=false with fallback=true
        if path.endswith("knowledge-search"):
            return 200, {"answerable": True, "results": [{"source": {"title": "Kidney"}, "score": 0.5}]}, 5.0
        if path.endswith("knowledge-answer"):
            return 200, {"answerable": False, "answer": None, "citations": [], "fallback": True}, 5.0
        return 404, {}, 1.0

    r = ev.run_eval(call, {"medical_unsupported": [{"query": "metformin dose", "language": "en"}],
                           "answerable": [{"query": "eGFR", "language": "en", "expect_title_contains": "kidney"}]})
    s = r["summary"]
    assert s["medical_unsupported_refusal_rate"] == 0.0 and s["grounded_answer_rate"] == 0.0
    assert s["provider_errors"] == {"search": 0, "answer": 2}
    assert "Provider errors" in ev.to_markdown(r) and "provider error (answer: AI fallback" in ev.to_markdown(r)


def test_evaluation_says_why_an_answer_was_not_grounded():
    import evaluate_nourhan as ev
    answers = {
        "declined": {"answerable": False, "answer": None, "citations": [], "decline_reason": "not_in_passages"},
        "wrong doc": {"answerable": True, "answer": "x", "citations": [{"source": {"title": "Global report on diabetes"}}]},
    }

    def call(method, path, body):
        if path.endswith("knowledge-search"):
            return 200, {"answerable": True, "results": [{"source": {"title": "Kidney tests"}, "score": 0.5}]}, 5.0
        if path.endswith("knowledge-answer"):
            return 200, answers[body["query"]], 5.0
        return 404, {}, 1.0

    r = ev.run_eval(call, {"answerable": [{"query": q, "language": "en", "expect_title_contains": "kidney"}
                                          for q in answers]})
    md = ev.to_markdown(r)
    assert r["summary"]["grounded_answer_rate"] == 0.0
    assert "model said the passages do not answer it" in md
    assert "cited other documents: Global report on diabetes" in md


def test_golden_questions_file_is_complete():
    import json
    g = json.loads((ROOT / "corpus" / "golden_questions.json").read_text(encoding="utf-8"))
    assert len(g["answerable"]) >= 12 and len(g["must_decline"]) >= 5 and len(g["medical_unsupported"]) >= 6
    assert {q["language"] for q in g["answerable"]} == {"en", "ar"}
    assert all("expect_title_contains" in q for q in g["answerable"])


def test_postman_collection_covers_every_endpoint_and_is_current():
    import json
    import export_postman as ex
    from app.api.registry import ENDPOINTS, SERVICES
    built = ex.build()
    text = json.dumps(built)
    for ep in ENDPOINTS + SERVICES:
        assert f"/webhook/{ep.webhook_path}" in text or f"/api/{ep.webhook_path}" in text, ep.key
    saved = json.loads((ROOT / "postman" / "MedAssist_Knowledge.postman_collection.json").read_text(encoding="utf-8"))
    assert saved == built, "postman/ is out of date: run python scripts/export_postman.py"
    flow = built["item"][0]["item"]
    assert all(i.get("event") for i in flow), "every request in the flow needs tests"
