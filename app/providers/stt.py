"""Speech-to-text with Groq Whisper (contract 5.6 placeholder, now real).

The patient always reviews and corrects the transcript before submitting (M12)."""
from __future__ import annotations

import logging
from pathlib import Path
from urllib.parse import urlparse

import httpx

from app.config import settings
from app.errors import ApiError
from app.storage import FileFetchError, read_bytes

log = logging.getLogger("medassist.stt")


def _transcribe_raw(audio: bytes, filename: str, language: str) -> dict:
    """Raw Groq call. Tests replace this function."""
    url = settings.GROQ_BASE_URL.rstrip("/") + "/audio/transcriptions"
    headers = {"Authorization": f"Bearer {settings.GROQ_API_KEY}"}
    files = {"file": (filename, audio)}
    data = {"model": settings.STT_MODEL, "language": language, "response_format": "verbose_json",
            "temperature": "0"}
    with httpx.Client(timeout=120) as client:
        r = client.post(url, headers=headers, files=files, data=data)
    if r.status_code >= 400:
        log.error("Groq STT HTTP %s: %s", r.status_code, r.text[:200])
        if r.status_code in (400, 413, 415, 422):
            raise ApiError(502, "TRANSCRIPTION_FAILED", "The audio could not be transcribed")
        raise ApiError(503, "STT_UNAVAILABLE", "Speech-to-text service is unavailable")
    return r.json()


def transcribe(audio_url: str, language: str) -> dict:
    if not settings.GROQ_API_KEY:
        raise ApiError(503, "STT_UNAVAILABLE", "Speech-to-text is not configured (set GROQ_API_KEY)")
    try:
        audio = read_bytes(audio_url, max_mb=25)
    except FileFetchError:
        raise ApiError(404, "AUDIO_NOT_FOUND", "Audio file cannot be downloaded")
    filename = Path(urlparse(audio_url).path).name or "audio.wav"
    try:
        result = _transcribe_raw(audio, filename, language)
    except httpx.HTTPError:
        raise ApiError(503, "STT_UNAVAILABLE", "Speech-to-text service is unavailable")
    text = (result.get("text") or "").strip()
    if not text:
        raise ApiError(502, "TRANSCRIPTION_FAILED", "No speech was recognised in the audio")
    from app.services.audit import log_audit_safe
    log_audit_safe(actor="system", action="stt_call", workflow_id="transcribe", model=settings.STT_MODEL)
    duration = result.get("duration")
    return {"transcript": text, "language": language,
            "duration_seconds": round(float(duration), 2) if duration is not None else None}
