"""ADDITIONS for local development (not part of contract v0.1):

POST /api/files/upload           save a file and get a file_url (replaces the gateway's upload)
GET  /health                     no auth; shows DB / provider configuration
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.concurrency import run_in_threadpool

from app import db, metrics
from app.config import settings
from app.errors import ApiError
from app.security import require_api_key
from app.storage import ALLOWED_AUDIO_EXT, ALLOWED_DOC_EXT, file_extension, save_upload

router = APIRouter(prefix="/api", dependencies=[Depends(require_api_key)], tags=["Additions"])
health_router = APIRouter(tags=["Health"])


@router.post("/files/upload", summary="ADDITION Upload a PDF/DOCX/TXT (or audio) and get its file_url",
             status_code=201)
async def upload_file(file: UploadFile = File(...)):
    ext = file_extension(file.filename)
    if ext not in ALLOWED_DOC_EXT | ALLOWED_AUDIO_EXT:
        raise ApiError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, DOCX, TXT or common audio files are supported")
    data = await file.read()
    if len(data) > settings.MAX_UPLOAD_MB * 1024 * 1024:
        raise ApiError(400, "INVALID_INPUT", f"File is larger than {settings.MAX_UPLOAD_MB} MB")
    if not data:
        raise ApiError(400, "INVALID_INPUT", "File is empty")
    url, _ = await run_in_threadpool(save_upload, data, file.filename or f"upload{ext}")
    return {"file_url": url, "original_filename": file.filename, "size_bytes": len(data)}


@router.get("/metrics", summary="ADDITION Response times, token use and estimated cost per workflow")
async def get_metrics():
    return metrics.snapshot()


@health_router.get("/health", summary="Health check (no key needed)")
async def health():
    status = await run_in_threadpool(db.ping)
    return {
        "status": "ok" if status["database"] == "ok" else "degraded",
        **status,
        "llm_configured": settings.llm_configured,
        "llm_model": settings.LLM_MODEL,
        "embeddings_configured": settings.embeddings_configured,
        "embedding_provider": settings.EMBEDDING_PROVIDER,
        "embedding_model": settings.EMBEDDING_MODEL,
        "embedding_dim": settings.EMBEDDING_DIM,
        "tts_enabled": settings.TTS_ENABLED,
        "api_key_configured": bool(settings.MEDASSIST_API_KEY),
    }
