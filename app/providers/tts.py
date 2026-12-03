"""Text-to-speech with Groq Orpheus (contract 5.1).

Orpheus accepts at most 200 characters per request and returns WAV, so longer text is
split at sentence/word boundaries, each piece is synthesized, and the WAV pieces are
joined into one file saved under storage/audio/.

The caller must ALWAYS keep the text it sent: that text is the transcript (rule 2.7).
"""
from __future__ import annotations

import io
import logging
import re
import struct
import wave

import httpx

from app import metrics
from app.config import settings
from app.errors import ApiError
from app.storage import save_audio

log = logging.getLogger("medassist.tts")

MAX_PIECE = 200
MAX_TEXT = 5000


class TTSUnavailable(Exception):
    pass


def split_text(text: str, limit: int = MAX_PIECE) -> list[str]:
    text = re.sub(r"\s+", " ", text).strip()
    if not text:
        return []
    sentences = re.split(r"(?<=[.!?؟。])\s+", text)
    pieces: list[str] = []
    current = ""
    for sentence in sentences:
        words = sentence.split(" ")
        for word in words:
            while len(word) > limit:  # a very long "word" (e.g. URL): hard split
                if current:
                    pieces.append(current)
                    current = ""
                pieces.append(word[:limit])
                word = word[limit:]
            candidate = f"{current} {word}".strip()
            if len(candidate) <= limit:
                current = candidate
            else:
                pieces.append(current)
                current = word
        # prefer to end pieces at sentence boundaries
        if current and len(current) > limit * 0.6:
            pieces.append(current)
            current = ""
    if current:
        pieces.append(current)
    return [p for p in pieces if p]


def _tts_raw(text: str, model: str, voice: str) -> bytes:
    """Raw Groq call returning WAV bytes. Tests replace this function."""
    url = settings.GROQ_BASE_URL.rstrip("/") + "/audio/speech"
    headers = {"Authorization": f"Bearer {settings.GROQ_API_KEY}", "Content-Type": "application/json"}
    payload = {"model": model, "voice": voice, "input": text, "response_format": "wav"}
    with httpx.Client(timeout=60) as client:
        r = client.post(url, json=payload, headers=headers)
    if r.status_code >= 400:
        hint = ""
        if "terms" in r.text.lower():
            hint = " (accept the model terms once in the Groq console playground)"
        log.error("Groq TTS HTTP %s%s: %s", r.status_code, hint, r.text[:200])
        raise TTSUnavailable(f"HTTP {r.status_code}")
    return r.content


def _wav_parts(data: bytes) -> tuple[tuple[int, int, int], bytes]:
    """Return ((channels, sample_width, rate), pcm). Tolerates streaming WAV headers."""
    try:
        with wave.open(io.BytesIO(data)) as w:
            return (w.getnchannels(), w.getsampwidth(), w.getframerate()), w.readframes(w.getnframes())
    except (wave.Error, EOFError):
        pass
    if data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise TTSUnavailable("provider did not return WAV audio")
    pos, fmt, pcm = 12, None, None
    while pos + 8 <= len(data):
        cid, size = data[pos:pos + 4], struct.unpack("<I", data[pos + 4:pos + 8])[0]
        body_start = pos + 8
        if cid == b"fmt ":
            _, channels, rate = struct.unpack("<HHI", data[body_start:body_start + 8])
            bits = struct.unpack("<H", data[body_start + 14:body_start + 16])[0]
            fmt = (channels, bits // 8, rate)
        elif cid == b"data":
            end = len(data) if size in (0, 0xFFFFFFFF) or body_start + size > len(data) else body_start + size
            pcm = data[body_start:end]
            break
        pos = body_start + size + (size & 1)
    if not fmt or pcm is None:
        raise TTSUnavailable("could not read WAV audio")
    return fmt, pcm


def _join_wavs(parts: list[bytes]) -> tuple[bytes, float]:
    fmt, pcm_all = None, bytearray()
    for part in parts:
        pfmt, pcm = _wav_parts(part)
        fmt = fmt or pfmt
        if pfmt != fmt:
            raise TTSUnavailable("audio pieces have different formats")
        pcm_all += pcm
    channels, width, rate = fmt  # type: ignore[misc]
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(channels)
        w.setsampwidth(width)
        w.setframerate(rate)
        w.writeframes(bytes(pcm_all))
    duration = len(pcm_all) / float(channels * width * rate) if rate else 0.0
    return buf.getvalue(), round(duration, 2)


def synthesize(text: str, language: str, voice: str | None = None, workflow_id: str = "tts") -> dict:
    """Returns {"audio_url", "duration_seconds", "characters"}. Raises TTSUnavailable."""
    if not settings.TTS_ENABLED:
        raise TTSUnavailable("TTS is disabled (TTS_ENABLED=false)")
    if not settings.GROQ_API_KEY:
        raise TTSUnavailable("GROQ_API_KEY is not set")
    model = settings.TTS_MODEL_AR if language == "ar" else settings.TTS_MODEL_EN
    voice = voice or (settings.TTS_VOICE_AR if language == "ar" else settings.TTS_VOICE_EN)
    pieces = split_text(text)
    if not pieces:
        raise TTSUnavailable("no text")
    try:
        wavs = [_tts_raw(p, model, voice) for p in pieces]
    except httpx.HTTPError as exc:
        metrics.record_tts(workflow_id, 0, ok=False)
        raise TTSUnavailable(exc.__class__.__name__)
    except TTSUnavailable:
        metrics.record_tts(workflow_id, 0, ok=False)
        raise
    metrics.record_tts(workflow_id, len(text))
    audio, duration = _join_wavs(wavs)
    url, _ = save_audio(audio, ".wav")
    return {"audio_url": url, "duration_seconds": duration, "characters": len(text)}


def synthesize_or_none(text: str | None, language: str, workflow_id: str = "tts") -> str | None:
    """Best effort for reminders/education: returns an audio URL, or None if TTS is unavailable."""
    if not text or not settings.TTS_ENABLED or not settings.GROQ_API_KEY:
        return None
    try:
        return synthesize(text, language, workflow_id=workflow_id)["audio_url"]
    except TTSUnavailable as exc:
        log.warning("TTS skipped: %s (transcript is still stored)", exc)
        return None


def tts_endpoint(text: str, language: str, voice: str | None, speed: float) -> dict:
    """S1 behaviour with contract error codes."""
    try:
        return synthesize(text, language, voice)
    except TTSUnavailable as exc:
        raise ApiError(503, "TTS_UNAVAILABLE", f"Text-to-speech is unavailable ({exc})")
