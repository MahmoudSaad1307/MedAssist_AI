"""Patient Education routes (N7–N10, X2 media regeneration, public media read)."""
from __future__ import annotations

import os
import re
from typing import Any, List, Optional

from fastapi import APIRouter, Request
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict

from clients import storage_client
from core.errors import AppError
from core.security import require_roles
from services import education_service as edu

router = APIRouter(prefix="/api", tags=["Patient Education (N7–N10, X2)"])


class EducationGenerateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    topic: Optional[str] = None
    languages: Optional[List[Any]] = None
    requested_by: Optional[str] = None


@router.get("/education")
async def n7_education_list(
    request: Request,
    audience: str = "patient",
    topic: Optional[str] = None,
    language: Optional[str] = None,
):
    if audience == "doctor":
        require_roles(request, "doctor", "admin")
    return await run_in_threadpool(
        edu.list_content,
        {"audience": audience, "topic": topic, "language": language},
    )


# Declared before /education/{content_id} so "pending" is not matched as content_id
@router.get("/education/pending")
async def n10_education_pending(
    request: Request,
    language: Optional[str] = None,
    limit: Optional[int] = None,
):
    require_roles(request, "doctor")
    return await run_in_threadpool(edu.pending_list, {"language": language, "limit": limit})


@router.post("/education/generate", status_code=201)
async def n9_education_generate(request: Request, payload: EducationGenerateIn):
    claims = require_roles(request, "doctor", "admin")
    body = payload.model_dump()
    if claims is not None:
        body["requested_by"] = claims.get("doctor_id") or claims["sub"]
    res = await run_in_threadpool(edu.generate_content, body)
    return JSONResponse(status_code=201, content=res)


@router.post("/education/{content_id}/media")
async def x2_education_media(request: Request, content_id: str):
    claims = require_roles(request, "doctor", "admin")
    body = {"content_id": content_id}
    if claims is not None:
        body["requested_by"] = claims.get("doctor_id") or claims["sub"]
    return await run_in_threadpool(edu.regenerate_media, body)


@router.get("/education/{content_id}")
async def n8_education_get(
    request: Request,
    content_id: str,
    audience: str = "patient",
):
    if audience == "doctor":
        require_roles(request, "doctor", "admin")
    return await run_in_threadpool(
        edu.get_content,
        {"content_id": content_id, "audience": audience},
    )


@router.get("/knowledge/media/{kind}/{filename}")
async def serve_knowledge_media(kind: str, filename: str):
    """Public read-only proxy for non-PHI generated SVG/WAV assets in local storage mode."""
    if kind not in ("images", "audio"):
        raise AppError(404, "FILE_NOT_FOUND", "Media asset not found")
    safe = os.path.basename(filename)
    if not safe or safe != filename or not re.match(r"^[A-Za-z0-9._-]+$", safe):
        raise AppError(400, "INVALID_INPUT", "Invalid media filename")
    data, content_type = await storage_client.download_object(f"knowledge/{kind}/{safe}")
    if safe.endswith(".svg"):
        content_type = "image/svg+xml"
    elif safe.endswith(".wav"):
        content_type = "audio/wav"
    return Response(content=data, media_type=content_type)
