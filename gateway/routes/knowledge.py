"""Medical Knowledge / RAG routes (N1–N6, X1 grounded answer, file upload)."""
from __future__ import annotations

import os
import re
import uuid
from typing import Any, Dict, Optional

from fastapi import APIRouter, File, Request, UploadFile
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict

from clients import storage_client
from core.errors import AppError
from core.security import require_roles
from services import knowledge_service as ks

router = APIRouter(prefix="/api", tags=["Medical Knowledge (N1–N6, X1)"])


class SearchFiltersIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    organization: Optional[str] = None
    topic: Optional[str] = None
    year_from: Optional[int] = None


class KnowledgeSearchIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    query: Optional[str] = None
    language: Optional[str] = None
    filters: Optional[SearchFiltersIn] = None
    top_k: Optional[int] = None


class DocumentCreateIn(BaseModel):
    model_config = ConfigDict(extra="ignore")
    file_url: Optional[str] = None
    original_filename: Optional[str] = None
    title: Optional[str] = None
    organization: Optional[str] = None
    year: Optional[int] = None
    topic: Optional[str] = None
    language: Optional[str] = None
    uploaded_by: Optional[str] = None


def _safe_filename(name: str) -> str:
    base = os.path.basename(name or "document.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return (cleaned or "document.bin")[:120]


@router.post("/files/upload", status_code=201)
async def upload_knowledge_file(request: Request, file: UploadFile = File(...)):
    require_roles(request, "admin")
    ext = ks.file_extension(file.filename)
    if ext not in ks.ALLOWED_DOC_EXT:
        raise AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, DOCX or TXT files are supported")

    data = await file.read()
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded file is empty")
    max_bytes = ks._max_upload_bytes()
    if len(data) > max_bytes:
        raise AppError(400, "INVALID_INPUT", f"File exceeds maximum {max_bytes // (1024 * 1024)} MB limit")

    safe = _safe_filename(file.filename or f"upload{ext}")
    object_path = f"knowledge/uploads/{uuid.uuid4().hex[:12]}_{safe}"
    content_type = (file.content_type or "application/octet-stream").strip()
    uploaded = await storage_client.upload_object(object_path, data, content_type)
    return {
        "file_url": uploaded["public_url"],
        "original_filename": file.filename or safe,
        "size_bytes": len(data),
    }


@router.post("/knowledge/search")
async def n1_knowledge_search(request: Request, payload: KnowledgeSearchIn):
    require_roles(request, "doctor", "admin")
    return await run_in_threadpool(ks.search, payload.model_dump())


@router.post("/knowledge/answer")
async def x1_knowledge_answer(request: Request, payload: KnowledgeSearchIn):
    claims = require_roles(request, "doctor", "admin")
    body = payload.model_dump()
    if claims is not None:
        body["actor"] = claims.get("doctor_id") or claims["sub"]
    return await run_in_threadpool(ks.answer, body)


@router.post("/knowledge/documents", status_code=202)
async def n2_knowledge_doc_create(request: Request, payload: DocumentCreateIn):
    claims = require_roles(request, "admin")
    body = payload.model_dump()
    if claims is not None:
        body["uploaded_by"] = claims["sub"]
    res = await run_in_threadpool(ks.create_document, body)
    return JSONResponse(status_code=202, content=res)


@router.get("/knowledge/documents")
async def n3_knowledge_doc_list(
    request: Request,
    status: Optional[str] = None,
    topic: Optional[str] = None,
    limit: Optional[int] = None,
):
    require_roles(request, "doctor", "admin")
    return await run_in_threadpool(ks.list_documents, {"status": status, "topic": topic, "limit": limit})


@router.get("/knowledge/documents/{document_id}")
async def n4_knowledge_doc_get(request: Request, document_id: str):
    require_roles(request, "doctor", "admin")
    return await run_in_threadpool(ks.get_document, {"document_id": document_id})


@router.delete("/knowledge/documents/{document_id}")
async def n5_knowledge_doc_delete(request: Request, document_id: str):
    claims = require_roles(request, "admin")
    body: Dict[str, Any] = {"document_id": document_id}
    if claims is not None:
        body["actor"] = claims["sub"]
    return await run_in_threadpool(ks.delete_document, body)


@router.post("/knowledge/documents/{document_id}/reingest", status_code=202)
async def n6_knowledge_doc_reingest(request: Request, document_id: str):
    claims = require_roles(request, "admin")
    body: Dict[str, Any] = {"document_id": document_id}
    if claims is not None:
        body["actor"] = claims["sub"]
    res = await run_in_threadpool(ks.reingest_document, body)
    return JSONResponse(status_code=202, content=res)
