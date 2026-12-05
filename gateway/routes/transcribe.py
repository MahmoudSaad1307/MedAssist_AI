"""Speech-to-Text (S6) route using uploaded storage audio or SSRF-checked URLs."""
from __future__ import annotations

import os
from typing import Optional
from urllib.parse import urlparse

from fastapi import APIRouter, Depends, Request
from pydantic import BaseModel, ConfigDict

from clients.storage_client import download_object
from core.deps import roles
from core.errors import AppError
from core.ownership import require_patient_access
from core.ratelimit import limiter
from core.safe_http import safe_download_bytes, validate_safe_url
from core.settings import load_settings
from services.clinical_ai import transcribe_audio_bytes

router = APIRouter(prefix="/api", tags=["Transcribe (S6)"])

MAX_AUDIO_BYTES = 20 * 1024 * 1024


class TranscribeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    audio_url: Optional[str] = None
    audio_id: Optional[str] = None
    language: str = "ar"


def _extract_raw_object_path(url: str) -> Optional[str]:
    parsed = urlparse(url.strip())
    marker = "/api/files/raw/"
    if marker in parsed.path:
        return parsed.path.split(marker, 1)[1].lstrip("/")
    return None


@router.post("/transcribe")
@limiter.limit("30/minute")
async def transcribe_audio(
    request: Request,
    req: TranscribeRequest,
    user: dict = Depends(roles("patient", "doctor", "admin")),
):
    if req.language not in ("ar", "en"):
        raise AppError(400, "INVALID_INPUT", "language must be 'ar' or 'en'")

    raw_url = (req.audio_url or "").strip()
    raw_id = (req.audio_id or "").strip()
    if not raw_url and not raw_id:
        raise AppError(400, "INVALID_INPUT", "audio_url or audio_id is required")

    ai_mode = os.getenv("MEDASSIST_AI_MODE", "auto").strip().lower()
    is_prod = load_settings().env == "production"

    data: bytes = b""
    filename = "audio.wav"
    content_type = "audio/wav"

    if raw_id:
        if "/" in raw_id or ".." in raw_id:
            raise AppError(400, "INVALID_INPUT", "Invalid audio_id")
        owner = user.get("patient_id") or "shared"
        object_path = f"audio/{owner}/{raw_id}.wav"
        data, content_type = await download_object(object_path)
        filename = f"{raw_id}.wav"
    else:
        obj_path = _extract_raw_object_path(raw_url)
        if obj_path is not None:
            parts = obj_path.split("/")
            if ".." in parts or len(parts) < 2 or parts[0] != "audio":
                raise AppError(400, "INVALID_INPUT", "Invalid audio storage path")
            require_patient_access(request, parts[1])
            data, content_type = await download_object(obj_path)
            filename = os.path.basename(obj_path) or "audio.wav"
        else:
            if ai_mode == "local" and not is_prod:
                # Validate scheme/host safety offline in local test mode without requiring external DNS
                parsed = urlparse(raw_url)
                host = (parsed.hostname or "").lower()
                if parsed.scheme.lower() not in ("http", "https") or host in ("localhost", "127.0.0.1", "0.0.0.0", "169.254.169.254"):
                    raise AppError(400, "INVALID_INPUT", "Unsupported or unsafe audio_url")
            else:
                validate_safe_url(raw_url)
                data = safe_download_bytes(raw_url, max_bytes=MAX_AUDIO_BYTES, timeout=30.0)
                filename = os.path.basename(urlparse(raw_url).path) or "audio.wav"

    return await transcribe_audio_bytes(
        data=data,
        filename=filename,
        content_type=content_type,
        language=req.language,
    )
