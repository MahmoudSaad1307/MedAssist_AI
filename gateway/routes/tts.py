"""TTS (S1) and authenticated PHI-safe audio retrieval routes."""
from __future__ import annotations

import os
import re
from typing import Optional

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict

from clients.storage_client import download_object, is_supabase_storage_enabled
from clients.tts_engine import AUDIO_STORE_DIR, synthesize_speech
from core.deps import current_user, roles
from core.errors import AppError
from core.flags import get_runtime_flags
from core.ownership import require_patient_access
from core.ratelimit import limiter

router = APIRouter(prefix="/api", tags=["TTS (S1)"])

_SAFE_AUDIO_NAME_RE = re.compile(r"^[A-Za-z0-9._-]+\.wav$")
_READALOUD_PATIENT_RE = re.compile(r"^readaloud_(pat_[A-Za-z0-9]+|patient_[A-Za-z0-9]+)_(?:ar|en)_[A-Za-z0-9]+\.wav$")


class TTSRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: str
    language: str
    voice: Optional[str] = None
    speed: Optional[float] = 1.0


@router.post("/tts")
@limiter.limit("30/minute")
def text_to_speech(request: Request, req: TTSRequest, _user: dict = Depends(roles("doctor", "admin"))):
    if not get_runtime_flags().get("tts_enabled", True):
        raise AppError(503, "SERVICE_DISABLED", "Text-to-Speech is temporarily disabled")
    return synthesize_speech(
        text=req.text,
        language=req.language,
        voice=req.voice,
        speed=req.speed,
    )


@router.get("/audio/{filename}")
async def serve_authenticated_audio(filename: str, request: Request, _user: dict = Depends(current_user)):
    """Serve synthesized TTS WAV audio only to authorized callers."""
    if not _SAFE_AUDIO_NAME_RE.match(filename):
        raise AppError(400, "INVALID_INPUT", "Invalid audio filename")

    readaloud_match = _READALOUD_PATIENT_RE.match(filename)
    if readaloud_match:
        require_patient_access(request, readaloud_match.group(1))

    if is_supabase_storage_enabled():
        try:
            data, content_type = await download_object(f"audio/tts/{filename}")
            return Response(content=data, media_type=content_type or "audio/wav")
        except AppError:
            pass

    disk_path = os.path.abspath(os.path.join(AUDIO_STORE_DIR, filename))
    if not disk_path.startswith(os.path.abspath(AUDIO_STORE_DIR)) or not os.path.isfile(disk_path):
        raise AppError(404, "FILE_NOT_FOUND", "Audio file not found")

    with open(disk_path, "rb") as fh:
        return Response(content=fh.read(), media_type="audio/wav")
