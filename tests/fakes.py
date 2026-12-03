"""Deterministic fake AI providers so tests run without API keys or internet.

They replace only the *raw* provider calls (_chat_completion, _embed_raw, _tts_raw,
_transcribe_raw), so the real validation / retry / audit / error-mapping code is tested.
"""
from __future__ import annotations

import hashlib
import io
import json
import math
import re
import wave
from datetime import date, timedelta

from app.config import settings

# ------------------------------------------------------------------ embeddings
_TOKEN = re.compile(r"\w+", re.UNICODE)


def fake_embed_raw(texts: list[str], kind: str) -> list[list[float]]:
    """Hashed bag-of-words vectors: texts sharing words get a high cosine similarity."""
    dim = settings.EMBEDDING_DIM
    out = []
    for text in texts:
        vec = [0.0] * dim
        for tok in _TOKEN.findall(text.lower()):
            h = int(hashlib.md5(tok.encode()).hexdigest(), 16)
            vec[h % dim] += 1.0
        norm = math.sqrt(sum(v * v for v in vec)) or 1.0
        out.append([v / norm for v in vec])
    return out


# ------------------------------------------------------------------ LLM
class FakeLLM:
    """Routes on the system prompt and returns plausible JSON (as a string)."""

    def __init__(self):
        self.calls: list[dict] = []
        self.fail_with: Exception | None = None
        self.bad_outputs_remaining = 0
        self.unsafe_writes_remaining = 0   # next N "write education" calls return dosing/diagnosis wording
        self.unsafe_translations_remaining = 0

    def __call__(self, messages, response_format, temperature, workflow_id):
        self.calls.append({"workflow_id": workflow_id, "messages": messages})
        if self.fail_with:
            raise self.fail_with
        if self.bad_outputs_remaining > 0:
            self.bad_outputs_remaining -= 1
            return "this is not json", "fake-model"
        system = messages[0]["content"]
        user = messages[1]["content"]
        if "patient education material from the numbered" in system:
            ids = re.findall(r"\[(chunk_\d+)\]", user)
            text = "HbA1c shows average blood sugar. Ask your doctor."
            if self.unsafe_writes_remaining > 0:
                self.unsafe_writes_remaining -= 1
                text = "You have diabetes. Take 500 mg twice daily. Ask your doctor."
            return json.dumps({"title": "What is HbA1c?", "text": text,
                               "key_points": ["HbA1c shows average blood sugar.", "It covers about three months.", "Ask your doctor."],
                               "caption": "A diagram of average blood sugar.",
                               "image_alt_text": "Bars over three months merging into one number.",
                               "audio_transcript": "HbA1c shows your average blood sugar.",
                               "used_chunk_ids": ids[:2]}), "fake-model"
        if "translate patient education" in system:
            text = "يوضح متوسط السكر. اسأل طبيبك."
            if self.unsafe_translations_remaining > 0:
                self.unsafe_translations_remaining -= 1
                text = "تناول 500 ملغ مرتين يوميا. أنت مصاب بالسكري."
            return json.dumps({"title": "ما هو السكر التراكمي؟", "text": text,
                               "key_points": ["يوضح السكر التراكمي المتوسط.", "يغطي نحو ثلاثة أشهر.", "اسأل طبيبك."],
                               "caption": "رسم يوضح متوسط السكر.", "image_alt_text": "أعمدة على ثلاثة أشهر.",
                               "audio_transcript": "يوضح السكر التراكمي متوسط السكر."}), "fake-model"
        if "clinician's question" in system:
            ids = re.findall(r"\[(chunk_\d+)\]", user)
            return json.dumps({"answerable": True, "answer": "HbA1c reflects average blood sugar over about "
                               "two to three months.", "used_chunk_ids": ids[:1]}), "fake-model"
        schema = None
        m = re.search(r"matches this JSON schema:\n(\{.*\})\s*(?:\n\n|$)", system, re.S)
        if m:
            schema = json.loads(m.group(1))
        if schema:
            return json.dumps(_from_schema(schema)), "fake-model"
        return "Plain text answer.", "fake-model"


def _from_schema(schema: dict):
    t = schema.get("type")
    if isinstance(t, list):
        t = [x for x in t if x != "null"][0]
    if t == "object":
        return {k: _from_schema(v) for k, v in schema.get("properties", {}).items()}
    if t == "array":
        return []
    if t == "number":
        return 0.5
    if t == "integer":
        return 1
    if t == "boolean":
        return True
    if "enum" in schema:
        return schema["enum"][0]
    return "2026-11-23"


# ------------------------------------------------------------------ speech
def make_wav(seconds: float = 0.1, rate: int = 24000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(rate)
        w.writeframes(b"\x00\x00" * int(rate * seconds))
    return buf.getvalue()


def fake_tts_raw(text: str, model: str, voice: str) -> bytes:
    assert len(text) <= 200, "Orpheus limit is 200 characters"
    return make_wav(0.1)


def fake_transcribe_raw(audio: bytes, filename: str, language: str) -> dict:
    return {"text": "The pain is still there at night", "duration": 3.1}
