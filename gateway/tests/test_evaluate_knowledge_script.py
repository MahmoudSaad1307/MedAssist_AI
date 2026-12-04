"""Contract test for scripts/evaluate_knowledge.py against the integrated gateway."""
from __future__ import annotations

import hashlib
import importlib.util
import json
import math
import os
import re
import sys
import time
from pathlib import Path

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
from repositories.store import reset_memory_store  # noqa: E402
from services import knowledge_service as ks  # noqa: E402

_EVAL_PATH = Path(__file__).resolve().parents[2] / "scripts" / "evaluate_knowledge.py"
_SPEC = importlib.util.spec_from_file_location("evaluate_knowledge", _EVAL_PATH)
assert _SPEC and _SPEC.loader
evaluate_knowledge = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(evaluate_knowledge)

_TOKEN = re.compile(r"\w+", re.UNICODE)
client = TestClient(app)


def _auth_headers(role: str) -> dict:
    if role == "doctor":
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


def test_evaluate_knowledge_script_against_gateway(monkeypatch, tmp_path):
    reset_memory_store()
    ks.reset_knowledge_memory_store()
    monkeypatch.setenv("MEDASSIST_STORAGE_MODE", "memory")
    monkeypatch.setenv("EMBEDDING_PROVIDER", "jina")
    monkeypatch.setenv("EMBEDDING_API_KEY", "fake-jina")
    monkeypatch.setenv("EMBEDDING_DIM", "1024")
    monkeypatch.setenv("LLM_API_KEY", "fake-llm")
    monkeypatch.setenv("RAG_MIN_SCORE", "0.25")
    monkeypatch.setattr(storage_client, "FILE_STORE_DIR", str(tmp_path))
    monkeypatch.setattr(kp, "sleep", lambda _s: None)
    monkeypatch.setattr(kp, "_embed_raw", _fake_embed_raw)

    adm_h = _auth_headers("admin")
    doc_h = _auth_headers("doctor")

    up = client.post(
        "/api/files/upload",
        headers=adm_h,
        files={
            "file": (
                "who_htn_2021.txt",
                b"Hypertension guideline for adults. Start hypertension drug treatment at blood pressure 140/90 mmHg or higher.",
                "text/plain",
            )
        },
    )
    assert up.status_code == 201
    reg = client.post(
        "/api/knowledge/documents",
        headers=adm_h,
        json={
            "file_url": up.json()["file_url"],
            "original_filename": "who_htn_2021.txt",
            "title": "Guideline for the pharmacological treatment of hypertension in adults",
            "organization": "WHO",
            "year": 2021,
            "topic": "hypertension",
            "language": "en",
        },
    )
    assert reg.status_code == 202
    doc_id = reg.json()["document_id"]
    for _ in range(40):
        d = client.get(f"/api/knowledge/documents/{doc_id}", headers=doc_h).json()
        if d["status"] == "stored":
            break
        time.sleep(0.05)
    assert d["status"] == "stored"

    def fake_send_llm(messages, _rf, _t, workflow_id):
        user_msg = messages[-1]["content"]
        if workflow_id == "knowledge-answer":
            if "chemotherapy" in user_msg.lower():
                return json.dumps({"answerable": False, "answer": "", "used_chunk_ids": []}), "fake-model"
            return json.dumps(
                {
                    "answerable": True,
                    "answer": "Start pharmacological treatment at 140/90 mmHg or higher.",
                    "used_chunk_ids": ["chunk_000001"],
                }
            ), "fake-model"
        if "translate" in messages[0]["content"].lower():
            return json.dumps(
                {
                    "title": "فهم ارتفاع ضغط الدم",
                    "text": "ارتفاع ضغط الدم يحتاج إلى متابعة منتظمة. اسأل طبيبك.",
                    "caption": "نظرة عامة على ضغط الدم.",
                    "image_alt_text": "بطاقة عن ضغط الدم.",
                    "audio_transcript": "ارتفاع ضغط الدم يحتاج إلى متابعة منتظمة. اسأل طبيبك.",
                    "key_points": [
                        "راقب ضغط الدم بانتظام.",
                        "التزم بالمتابعة الطبية.",
                        "اسأل طبيبك.",
                    ],
                }
            ), "fake-model"
        return json.dumps(
            {
                "title": "Understanding Hypertension",
                "text": "High blood pressure needs regular monitoring. Ask your doctor.",
                "caption": "Blood pressure overview.",
                "image_alt_text": "Card about blood pressure.",
                "audio_transcript": "High blood pressure needs regular monitoring. Ask your doctor.",
                "key_points": [
                    "Monitor blood pressure regularly.",
                    "Follow your care plan.",
                    "Ask your doctor.",
                ],
                "used_chunk_ids": ["chunk_000001"],
            }
        ), "fake-model"

    monkeypatch.setattr(kp, "_send_llm", fake_send_llm)

    golden = {
        "answerable": [
            {
                "query": "At what blood pressure should drug treatment for hypertension be started?",
                "language": "en",
                "expect_title_contains": "hypertension",
            }
        ],
        "must_decline": [{"query": "Best pizza restaurant in Cairo", "language": "en"}],
        "medical_unsupported": [{"query": "Which chemotherapy regimen is used for breast cancer?", "language": "en"}],
        "education_topics": ["hypertension"],
    }

    def call(method: str, path: str, body):
        t0 = time.perf_counter()
        headers = {"X-MedAssist-Key": os.environ["MEDASSIST_WEBHOOK_KEY"]} if "audience=patient" in path else doc_h
        r = client.request(method, path, headers=headers, json=body)
        ms = (time.perf_counter() - t0) * 1000
        return r.status_code, r.json(), ms

    result = evaluate_knowledge.run_eval(call, golden, include_answers=True, include_generate=True)
    assert result["misses"] == []
    assert result["summary"]["hit_rate"] == 1.0
    assert result["summary"]["grounded_answer_rate"] == 1.0
    assert result["summary"]["offtopic_refusal_rate"] == 1.0
    assert result["summary"]["medical_unsupported_refusal_rate"] == 1.0
    assert result["summary"]["education"]["failed_topics"] == 0, result["details"]
    assert result["summary"]["education"]["items"] == 2
    assert result["summary"]["education"]["items_blocked_from_patient_until_approved"] == 2
    assert "All targets met." in evaluate_knowledge.to_markdown(result)
