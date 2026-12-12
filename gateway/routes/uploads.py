"""Direct signed upload lifecycle (/api/uploads/init -> direct PUT -> /api/uploads/complete)."""
from __future__ import annotations

import os
import re
import uuid
from typing import Any, Dict, Optional

from fastapi import APIRouter, BackgroundTasks, Request
from pydantic import BaseModel, Field

from clients.storage_client import (
    create_signed_upload_url,
    download_object,
    upload_object,
)
from core.errors import AppError
from core.flags import get_runtime_flags
from core.security import require_roles
from core.settings import load_settings
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.store import StoreRepository, _use_postgres
from services.medical_records import repository as lab_repo
from services.medical_records.lab_logic import normalize_category, validate_upload
from worker import enqueue_document_processing

router = APIRouter(prefix="/api/uploads", tags=["Direct Signed Uploads"])

MAX_UPLOAD_BYTES = 20 * 1024 * 1024
ALLOWED_CONTENT_TYPES = {"application/pdf", "image/png", "image/jpeg", "image/jpg"}


def _sanitize_filename(name: str) -> str:
    base = os.path.basename(name or "document.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "document.bin"


_EXT_MIME = {
    ".pdf": "application/pdf",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}


def _resolve_content_type(file_name: str, declared: str) -> str:
    ctype = (declared or "").strip().lower()
    if ctype and ctype != "application/octet-stream":
        return ctype
    ext = os.path.splitext(file_name or "")[1].lower()
    return _EXT_MIME.get(ext, ctype)


class InitUploadRequest(BaseModel):
    patient_id: str = Field(min_length=1)
    file_name: str = Field(min_length=1, max_length=255)
    content_type: str = Field(default="application/octet-stream", max_length=120)
    file_size_bytes: int = Field(gt=0, le=MAX_UPLOAD_BYTES)
    category: str = "laboratory"


class CompleteUploadRequest(BaseModel):
    document_id: str = Field(min_length=1)


@router.post("/init", status_code=201)
async def init_signed_upload(req: InitUploadRequest, request: Request):
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Authentication required")

    if not get_runtime_flags().get("uploads_enabled", True):
        raise AppError(503, "SERVICE_DISABLED", "Document uploads are temporarily disabled")

    patient_id = req.patient_id.strip()
    if claims.get("role") == "patient" and patient_id != claims.get("patient_id"):
        raise AppError(403, "FORBIDDEN", "You can only upload documents to your own record")

    category = normalize_category(req.category)
    if category is None:
        raise AppError(400, "INVALID_INPUT", "Invalid document category")
    db_category = category.replace("_", "-")

    ctype = _resolve_content_type(req.file_name, req.content_type)
    if ctype not in ALLOWED_CONTENT_TYPES:
        raise AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, PNG and JPG files are accepted")

    doc_id = f"docm_{uuid.uuid4().hex[:10]}"
    safe_name = _sanitize_filename(req.file_name)
    object_path = f"documents/{patient_id}/{doc_id}/{safe_name}"
    signed = await create_signed_upload_url(object_path, expires_in=300)

    gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
    file_url = f"{gateway_base}/api/files/{doc_id}"
    storage_url = f"{gateway_base}/api/files/raw/{object_path}"
    uploaded_at = now_cairo_iso()
    actor = claims.get("doctor_id") or claims["sub"]

    record: Dict[str, Any] = {
        "document_id": doc_id,
        "patient_id": patient_id,
        "file_name": safe_name,
        "category": db_category,
        "mime_type": ctype,
        "file_size_bytes": req.file_size_bytes,
        "object_path": object_path,
        "storage_url": storage_url,
        "file_url": file_url,
        "status": "uploading",
        "uploaded_by": actor,
        "uploaded_at": uploaded_at,
        "page_count": None,
        "error_message": None,
        "processing_step": "queued",
        "report_date": None,
    }

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                """
                INSERT INTO medical_documents
                (document_id, patient_id, file_name, category, mime_type, file_size_bytes,
                 object_path, storage_url, file_url, status, uploaded_by, uploaded_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    record["document_id"],
                    record["patient_id"],
                    record["file_name"],
                    record["category"],
                    record["mime_type"],
                    record["file_size_bytes"],
                    record["object_path"],
                    record["storage_url"],
                    record["file_url"],
                    record["status"],
                    record["uploaded_by"],
                    record["uploaded_at"],
                ),
            )
    else:
        lab_repo.DOC_MEM_STORE[doc_id] = record

    return {
        "document_id": doc_id,
        "object_path": object_path,
        "storage_backend": signed.get("storage_backend", "local"),
        "upload_url": signed["upload_url"],
        "method": "PUT",
        "headers": {"Content-Type": ctype},
        "expires_in": int(signed.get("expires_in", "300")),
    }


def _authorize_direct_put(object_path: str, claims: Dict[str, Any]) -> None:
    """Allow a direct PUT only to the exact path issued by /init, by the user who started that upload, while
    the document is still 'uploading'. Anything else looks the same as a missing target, so a caller cannot
    probe other patients' paths or overwrite a file that was already finalized."""
    not_found = AppError(404, "DOCUMENT_NOT_FOUND", "Upload target not found")
    parts = object_path.split("/")
    if len(parts) != 4 or parts[0] != "documents" or any(p in ("", ".", "..") for p in parts):
        raise not_found
    doc = lab_repo.get_document(parts[2])
    if doc is None or doc.get("object_path") != object_path or doc.get("status") != "uploading":
        raise not_found
    if doc.get("uploaded_by") != (claims.get("doctor_id") or claims["sub"]):
        raise not_found


@router.put("/direct/{object_path:path}")
async def direct_local_upload(object_path: str, request: Request):
    """Local / memory-mode PUT receiver matching signed upload contract when Supabase isn't configured."""
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Authentication required")
    _authorize_direct_put(object_path, claims)
    # Refuse an oversized upload before it is loaded: first by the declared length, then while streaming,
    # because the header can be missing or wrong.
    declared = (request.headers.get("content-length") or "").strip()
    if declared.isdigit() and int(declared) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "File exceeds maximum 20 MB limit")
    chunks: list[bytes] = []
    received = 0
    async for chunk in request.stream():
        received += len(chunk)
        if received > MAX_UPLOAD_BYTES:
            raise AppError(400, "INVALID_INPUT", "File exceeds maximum 20 MB limit")
        chunks.append(chunk)
    body = b"".join(chunks)
    if not body:
        raise AppError(400, "INVALID_INPUT", "Uploaded file is empty")
    ctype = (request.headers.get("content-type") or "application/octet-stream").strip()
    uploaded = await upload_object(object_path, body, ctype)
    return {"status": "uploaded", "object_path": uploaded["object_path"]}


@router.post("/complete")
async def complete_signed_upload(req: CompleteUploadRequest, request: Request, background_tasks: BackgroundTasks):
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Authentication required")

    doc = lab_repo.get_document(req.document_id.strip())
    if doc is None:
        raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{req.document_id}' not found")
    if claims.get("role") == "patient" and doc.get("patient_id") != claims.get("patient_id"):
        raise AppError(403, "FORBIDDEN", "You can only finalize your own document uploads")
    if doc.get("status") != "uploading":
        raise AppError(409, "INVALID_STATE", "Upload has already been finalized")

    data, detected_ctype = await download_object(doc["object_path"])
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "File exceeds maximum 20 MB limit")
    if validate_upload(doc["file_name"], doc.get("mime_type") or detected_ctype, data) is not None:
        raise AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, PNG and JPG files are accepted")

    lab_repo.update_document(
        doc["document_id"],
        status="uploaded",
        processing_step="queued",
        file_size_bytes=len(data),
    )
    actor = claims.get("doctor_id") or claims["sub"]
    StoreRepository.write_audit(
        actor=actor,
        action="medical_document_uploaded",
        workflow_id="uploads-complete",
        entity_type="medical_document",
        entity_id=doc["document_id"],
    )
    enqueue_document_processing(doc["document_id"], actor, background_tasks=background_tasks)

    updated = lab_repo.get_document(doc["document_id"]) or dict(doc)
    updated["status"] = "processing"
    updated["processing_step"] = updated.get("processing_step") or "queued"
    return {k: v for k, v in updated.items() if k not in ("object_path", "storage_url")}
