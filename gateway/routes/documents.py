import os
import re
import uuid
from typing import Any, Dict, List, Optional
from fastapi import APIRouter, File, Form, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict
from clients.n8n_client import forward_to_n8n, should_proxy_to_n8n
from clients.storage_client import download_object, upload_object
from core.errors import AppError
from core.security import require_roles
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.clinic_store import ClinicRepository
from repositories.store import StoreRepository, _use_postgres

router = APIRouter(prefix="/api", tags=["Documents & Labs (F1–F7)"])

ALLOWED_CATEGORIES = {"laboratory", "imaging", "medication", "clinical-history"}
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB

_DOC_MEM_STORE: Dict[str, Dict[str, Any]] = {}


def reset_documents_memory_store() -> None:
    _DOC_MEM_STORE.clear()


def _sanitize_filename(name: str) -> str:
    base = os.path.basename(name or "document.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "document.bin"


class LabReviewItem(BaseModel):
    model_config = ConfigDict(extra="forbid")

    result_id: str
    decision: str  # "validate" | "edit" | "flag"
    verified_value: Optional[float] = None
    test_name: Optional[str] = None
    unit: Optional[str] = None
    ref_min: Optional[float] = None
    ref_max: Optional[float] = None
    observed_at: Optional[str] = None
    reason: Optional[str] = None


class LabReviewSubmitRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str
    decisions: List[LabReviewItem]
    reviewer_id: Optional[str] = None


class LabExplainRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str
    language: str = "ar"


@router.post("/documents/upload", status_code=201)
async def f1_upload_document(
    request: Request,
    file: UploadFile = File(...),
    patient_id: str = Form(...),
    category: str = Form("laboratory"),
    title: Optional[str] = Form(None),
):
    claims = require_roles(request, "patient", "doctor", "admin")
    if not patient_id.strip():
        raise AppError(400, "INVALID_INPUT", "patient_id is required")
    if category not in ALLOWED_CATEGORIES:
        raise AppError(
            400,
            "INVALID_INPUT",
            f"category must be one of: {', '.join(sorted(ALLOWED_CATEGORIES))}",
        )

    data = await file.read()
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "File exceeds maximum 20 MB limit")

    doc_id = f"docm_{uuid.uuid4().hex[:10]}"
    safe_name = _sanitize_filename(file.filename or "upload.bin")
    content_type = (file.content_type or "application/octet-stream").strip()
    object_path = f"documents/{patient_id.strip()}/{doc_id}/{safe_name}"

    uploaded = await upload_object(object_path, data, content_type)
    gateway_base = os.getenv("GATEWAY_BASE_URL", "http://localhost:8000").rstrip("/")
    file_url = f"{gateway_base}/api/files/{doc_id}"
    uploaded_at = now_cairo_iso()
    actor = (claims.get("doctor_id") or claims["sub"]) if claims else patient_id.strip()

    record: Dict[str, Any] = {
        "document_id": doc_id,
        "patient_id": patient_id.strip(),
        "file_name": title.strip() if title and title.strip() else safe_name,
        "category": category,
        "mime_type": content_type,
        "file_size_bytes": len(data),
        "object_path": uploaded["object_path"],
        "storage_url": uploaded["public_url"],
        "file_url": file_url,
        "status": "uploaded",
        "uploaded_by": actor,
        "uploaded_at": uploaded_at,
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
        _DOC_MEM_STORE[doc_id] = record

    StoreRepository.write_audit(
        actor=actor,
        action="medical_document_uploaded",
        workflow_id="documents-upload",
        entity_type="medical_document",
        entity_id=doc_id,
    )

    if should_proxy_to_n8n():
        await forward_to_n8n(
            "documents-upload",
            {
                "document_id": doc_id,
                "patient_id": record["patient_id"],
                "category": record["category"],
                "file_name": record["file_name"],
                "mime_type": record["mime_type"],
                "file_url": record["file_url"],
                "storage_url": record["storage_url"],
            },
        )

    return record


@router.post("/audio/upload", status_code=201)
async def upload_audio_recording(
    request: Request,
    file: UploadFile = File(...),
    patient_id: Optional[str] = Form(None),
):
    claims = require_roles(request, "patient", "doctor", "admin")
    data = await file.read()
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded audio file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "Audio file exceeds 20 MB limit")

    audio_id = f"audrec_{uuid.uuid4().hex[:10]}"
    safe_name = _sanitize_filename(file.filename or "recording.wav")
    ext = os.path.splitext(safe_name)[1] or ".wav"
    content_type = (file.content_type or "audio/wav").strip()
    owner = (patient_id or (claims.get("patient_id") if claims else None) or "shared").strip()
    object_path = f"audio/{owner}/{audio_id}{ext}"

    uploaded = await upload_object(object_path, data, content_type)
    actor = (claims.get("sub") if claims else owner) or "service"
    StoreRepository.write_audit(
        actor=actor,
        action="audio_uploaded",
        workflow_id="audio-upload",
        entity_type="audio",
        entity_id=audio_id,
    )
    return {
        "audio_id": audio_id,
        "audio_url": uploaded["public_url"],
        "storage_backend": uploaded["storage_backend"],
        "content_type": content_type,
        "size_bytes": len(data),
    }


@router.get("/files/raw/{object_path:path}")
async def serve_raw_storage_object(object_path: str, request: Request):
    require_roles(request, "patient", "doctor", "admin")
    data, content_type = await download_object(object_path)
    return Response(content=data, media_type=content_type)


@router.get("/files/{document_id}")
async def serve_document_file(document_id: str, request: Request):
    require_roles(request, "patient", "doctor", "admin")
    doc: Optional[Dict[str, Any]] = None
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                "SELECT document_id, file_name, mime_type, object_path FROM medical_documents WHERE document_id = %s",
                (document_id,),
            )
            row = cur.fetchone()
            doc = dict(row) if row else None
    else:
        doc = _DOC_MEM_STORE.get(document_id)

    if not doc or not doc.get("object_path"):
        raise AppError(404, "FILE_NOT_FOUND", f"Document '{document_id}' not found")

    data, fetched_ct = await download_object(doc["object_path"])
    media_type = doc.get("mime_type") or fetched_ct or "application/octet-stream"
    safe_name = _sanitize_filename(doc.get("file_name") or f"{document_id}.bin")
    return Response(
        content=data,
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{safe_name}"'},
    )


@router.get("/documents")
async def f2_list_documents(
    request: Request,
    patient_id: Optional[str] = None,
    category: Optional[str] = None,
    status: Optional[str] = None,
):
    require_roles(request, "patient", "doctor", "admin")
    if should_proxy_to_n8n():
        return await forward_to_n8n(
            "documents-list",
            {"patient_id": patient_id, "category": category, "status": status},
        )

    if _use_postgres():
        clauses: List[str] = []
        params: List[Any] = []
        if patient_id:
            clauses.append("patient_id = %s")
            params.append(patient_id)
        if category:
            clauses.append("category = %s")
            params.append(category)
        if status:
            clauses.append("status = %s")
            params.append(status)
        where = f"WHERE {' AND '.join(clauses)}" if clauses else ""
        with get_db_cursor() as cur:
            cur.execute(
                f"SELECT * FROM medical_documents {where} ORDER BY uploaded_at DESC LIMIT 100",
                tuple(params),
            )
            rows = [dict(r) for r in cur.fetchall()]
            for r in rows:
                if r.get("uploaded_at") and hasattr(r["uploaded_at"], "isoformat"):
                    r["uploaded_at"] = r["uploaded_at"].isoformat()
            return {"documents": rows}

    items = list(_DOC_MEM_STORE.values())
    if patient_id:
        items = [d for d in items if d["patient_id"] == patient_id]
    if category:
        items = [d for d in items if d["category"] == category]
    if status:
        items = [d for d in items if d["status"] == status]
    items.sort(key=lambda d: d["uploaded_at"], reverse=True)
    return {"documents": items}


@router.get("/documents/{document_id}")
async def f3_get_document(document_id: str, request: Request):
    require_roles(request, "patient", "doctor", "admin")
    if should_proxy_to_n8n():
        return await forward_to_n8n("documents-get", {"document_id": document_id})

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM medical_documents WHERE document_id = %s", (document_id,))
            row = cur.fetchone()
            if not row:
                raise AppError(404, "NOT_FOUND", f"Document '{document_id}' not found")
            doc = dict(row)
            if doc.get("uploaded_at") and hasattr(doc["uploaded_at"], "isoformat"):
                doc["uploaded_at"] = doc["uploaded_at"].isoformat()
            return doc

    doc = _DOC_MEM_STORE.get(document_id)
    if not doc:
        raise AppError(404, "NOT_FOUND", f"Document '{document_id}' not found")
    return doc


@router.post("/documents/{document_id}/analyze")
async def f4_analyze_lab_report(document_id: str, request: Request):
    require_roles(request, "doctor", "admin")
    return await forward_to_n8n("lab-analyze", {"document_id": document_id})


@router.post("/labs/{document_id}/review")
async def f5_submit_lab_review(document_id: str, request: Request, req: LabReviewSubmitRequest):
    claims = require_roles(request, "doctor", "admin")
    if claims is not None:
        reviewer_id = claims.get("doctor_id") or claims["sub"]
    else:
        reviewer_id = (req.reviewer_id or "").strip()
        if not reviewer_id:
            raise AppError(400, "INVALID_INPUT", "reviewer_id is required")

    if should_proxy_to_n8n():
        return await forward_to_n8n(
            "lab-review-submit",
            {
                "document_id": document_id,
                "patient_id": req.patient_id,
                "reviewer_id": reviewer_id,
                "decisions": [d.model_dump() for d in req.decisions],
            },
        )

    synced = 0
    now_str = now_cairo_iso()
    if _use_postgres():
        with get_db_cursor() as cur:
            for item in req.decisions:
                if item.decision not in ("validate", "edit", "flag"):
                    raise AppError(400, "INVALID_INPUT", "decision must be 'validate', 'edit', or 'flag'")
                status_val = "validated" if item.decision in ("validate", "edit") else "flagged"
                cur.execute(
                    """
                    INSERT INTO lab_review_decisions
                    (decision_id, document_id, result_id, patient_id, decision, verified_value, reason, reviewer_id, decided_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        f"lrd_{uuid.uuid4().hex[:8]}",
                        document_id,
                        item.result_id,
                        req.patient_id,
                        status_val,
                        item.verified_value,
                        item.reason,
                        reviewer_id,
                        now_str,
                    ),
                )
                if status_val == "validated":
                    synced += 1
    else:
        for item in req.decisions:
            if item.decision not in ("validate", "edit", "flag"):
                raise AppError(400, "INVALID_INPUT", "decision must be 'validate', 'edit', or 'flag'")
            if item.decision in ("validate", "edit"):
                synced += 1

    StoreRepository.write_audit(
        actor=reviewer_id,
        action="lab_review_submitted",
        workflow_id="lab-review-submit",
        entity_type="medical_document",
        entity_id=document_id,
    )
    return {
        "document_id": document_id,
        "reviewer_id": reviewer_id,
        "synced_observations": synced,
        "decided_at": now_str,
    }


@router.post("/labs/{document_id}/explain")
async def f6_explain_lab_report(document_id: str, request: Request, req: LabExplainRequest):
    require_roles(request, "patient", "doctor", "admin")
    return await forward_to_n8n(
        "lab-explain",
        {"document_id": document_id, "patient_id": req.patient_id, "language": req.language},
    )


@router.get("/patients/{patient_id}/lab-trends")
async def f7_get_lab_trends(patient_id: str, request: Request):
    require_roles(request, "patient", "doctor", "admin")
    if should_proxy_to_n8n():
        return await forward_to_n8n("lab-trends", {"patient_id": patient_id})

    observations = ClinicRepository.list_observations(patient_id)
    return {"patient_id": patient_id, "observations": observations}
