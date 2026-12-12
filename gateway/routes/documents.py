import logging
import os
import re
import uuid
from typing import Any, Dict, List, Literal, Optional
from fastapi import APIRouter, BackgroundTasks, Body, File, Form, Request, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from clients.storage_client import download_object, upload_object
from core.errors import AppError
from core.flags import get_runtime_flags
from core.security import require_roles
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.store import StoreRepository, _use_postgres
from services.medical_records import repository as lab_repo
from services.medical_records.lab_logic import (
    apply_review,
    can_chart_as_one_series,
    normalize_category,
    select_validated_observations,
    validate_upload,
)
from services.medical_records.processing import process_document
from worker import enqueue_document_processing

router = APIRouter(prefix="/api", tags=["Documents & Labs (F1–F7)"])
logger = logging.getLogger(__name__)

ALLOWED_CATEGORIES = {"laboratory", "imaging", "medication", "clinical-history"}
MAX_UPLOAD_BYTES = 20 * 1024 * 1024  # 20 MB

# Shared with the background processing task (services/medical_records/repository.py).
_DOC_MEM_STORE: Dict[str, Dict[str, Any]] = lab_repo.DOC_MEM_STORE


def reset_documents_memory_store() -> None:
    lab_repo.reset_lab_memory_store()


def _to_gateway_category(category: Optional[str]) -> Optional[str]:
    """The database spells it 'clinical-history'; the UI model uses 'clinical_history'. Accept both."""
    normalized = normalize_category(category)
    return None if normalized is None else normalized.replace("_", "-")


def _sanitize_filename(name: str) -> str:
    base = os.path.basename(name or "document.bin")
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or "document.bin"


# Storage details never leave the gateway: the bucket may be public, so a returned storage_url would let anyone
# with the link read a patient's file. People open the original through the authenticated /api/files route.
_INTERNAL_DOCUMENT_FIELDS = ("object_path", "storage_url")


def _public_document(doc: Dict[str, Any]) -> Dict[str, Any]:
    return {key: value for key, value in doc.items() if key not in _INTERNAL_DOCUMENT_FIELDS}


def _signed_in(claims: Optional[Dict[str, Any]]) -> Dict[str, Any]:
    """Routes used by people need a signed-in user. The shared service key is not a person: the web proxy adds
    it to every request, including logged-out ones, so on its own it must not open patient data."""
    if claims is None:
        raise AppError(401, "UNAUTHORIZED", "Please sign in to continue")
    return claims


def _is_foreign_patient(claims: Dict[str, Any], patient_id: Optional[str]) -> bool:
    """True when a signed-in patient asks for data that belongs to a different patient."""
    return claims.get("role") == "patient" and claims.get("patient_id") != patient_id


class ReviewValuesIn(BaseModel):
    model_config = ConfigDict(extra="forbid")

    value_number: Optional[float] = Field(None, allow_inf_nan=False)
    unit: Optional[str] = None
    low: Optional[float] = Field(None, allow_inf_nan=False)
    high: Optional[float] = Field(None, allow_inf_nan=False)


class LabReviewRequest(BaseModel):
    """One review decision for one extracted result (matches the frontend ReviewSubmissionSchema)."""

    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(min_length=1)
    result_id: str = Field(min_length=1)
    expected_version: int = Field(ge=1)
    decision: Literal["verify", "correct", "flag"]
    edit: Optional[ReviewValuesIn] = None
    flag_reason: Optional[str] = None
    acknowledge_uncertain: bool = False


_REVIEW_ERROR_MESSAGES = {
    "VERSION_CONFLICT": "This result was changed by someone else. Reload it and review again.",
    "ALREADY_REVIEWED": "This result has already been reviewed. Correct it first to change it.",
    "INVALID_INPUT": "The review request is not valid.",
}
_REVIEW_AUDIT_ACTIONS = {
    "verify": "lab_result_verified",
    "correct": "lab_result_corrected",
    "flag": "lab_result_flagged",
}


@router.post("/documents/upload", status_code=201)
async def f1_upload_document(
    request: Request,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    patient_id: str = Form(...),
    category: str = Form("laboratory"),
    title: Optional[str] = Form(None),
):
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))
    if not get_runtime_flags().get("uploads_enabled", True):
        raise AppError(503, "SERVICE_DISABLED", "Document uploads are temporarily disabled")
    if not patient_id.strip():
        raise AppError(400, "INVALID_INPUT", "patient_id is required")
    if _is_foreign_patient(claims, patient_id.strip()):
        raise AppError(403, "FORBIDDEN", "You can only upload documents to your own record")
    gateway_category = _to_gateway_category(category)
    if gateway_category is None:
        raise AppError(
            400,
            "INVALID_INPUT",
            f"category must be one of: {', '.join(sorted(ALLOWED_CATEGORIES))}",
        )
    category = gateway_category

    # Read at most one byte over the limit, so an oversized file is refused without being loaded into memory.
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "File exceeds maximum 20 MB limit")
    if validate_upload(file.filename, file.content_type, data) is not None:
        raise AppError(400, "UNSUPPORTED_FILE_TYPE", "Only PDF, PNG and JPG files are accepted")

    doc_id = f"docm_{uuid.uuid4().hex[:10]}"
    safe_name = _sanitize_filename(file.filename or "upload.bin")
    content_type = (file.content_type or "application/octet-stream").strip()
    object_path = f"documents/{patient_id.strip()}/{doc_id}/{safe_name}"

    uploaded = await upload_object(object_path, data, content_type)
    from core.settings import load_settings

    gateway_base = (load_settings().gateway_base_url or "http://localhost:8000").rstrip("/")
    file_url = f"{gateway_base}/api/files/{doc_id}"
    uploaded_at = now_cairo_iso()
    actor = claims.get("doctor_id") or claims["sub"]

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
        "page_count": None,
        "error_message": None,
        "processing_step": "queued",
        "report_date": None,
        "suggested_category": None,
        "suggestion_source": None,
        "suggestion_confidence": None,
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

    # Processing runs after the response is sent (Procrastinate worker in prod, BackgroundTasks locally).
    enqueue_document_processing(doc_id, actor, background_tasks=background_tasks)

    return _public_document(record)


@router.post("/audio/upload", status_code=201)
async def upload_audio_recording(
    request: Request,
    file: UploadFile = File(...),
    patient_id: Optional[str] = Form(None),
):
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))
    data = await file.read()
    if not data:
        raise AppError(400, "INVALID_INPUT", "Uploaded audio file is empty")
    if len(data) > MAX_UPLOAD_BYTES:
        raise AppError(400, "INVALID_INPUT", "Audio file exceeds 20 MB limit")

    audio_id = f"audrec_{uuid.uuid4().hex[:10]}"
    safe_name = _sanitize_filename(file.filename or "recording.wav")
    ext = os.path.splitext(safe_name)[1] or ".wav"
    content_type = (file.content_type or "audio/wav").strip()
    if claims.get("role") == "patient":
        owner = claims.get("patient_id") or claims["sub"]
        if patient_id and patient_id.strip() != owner:
            raise AppError(403, "FORBIDDEN", "Patients may only upload audio for their own record")
    else:
        owner = (patient_id or "shared").strip()
    object_path = f"audio/{owner}/{audio_id}{ext}"

    uploaded = await upload_object(object_path, data, content_type)
    actor = claims["sub"]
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
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))
    parts = object_path.split("/")
    if ".." in parts or "" in parts:
        raise AppError(400, "INVALID_INPUT", "Invalid file path")
    if claims.get("role") == "patient" and (
        len(parts) < 2 or parts[0] not in ("documents", "audio") or parts[1] != claims.get("patient_id")
    ):
        raise AppError(404, "FILE_NOT_FOUND", "File not found")
    data, content_type = await download_object(object_path)
    return Response(content=data, media_type=content_type)


@router.get("/files/{document_id}")
async def serve_document_file(document_id: str, request: Request):
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))
    doc: Optional[Dict[str, Any]] = None
    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute(
                "SELECT document_id, patient_id, file_name, mime_type, object_path FROM medical_documents WHERE document_id = %s",
                (document_id,),
            )
            row = cur.fetchone()
            doc = dict(row) if row else None
    else:
        doc = _DOC_MEM_STORE.get(document_id)

    # A patient asking for someone else's file gets the same answer as for a missing file.
    if not doc or not doc.get("object_path") or _is_foreign_patient(claims, doc.get("patient_id")):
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
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))
    if claims.get("role") == "patient":
        # A patient only ever sees their own documents, whatever filter they send.
        if patient_id and patient_id != claims.get("patient_id"):
            raise AppError(403, "FORBIDDEN", "You can only view your own documents")
        patient_id = claims.get("patient_id") or "__none__"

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
            public_rows = [_public_document(r) for r in rows]
            return {"items": public_rows, "total": len(public_rows)}

    items = list(_DOC_MEM_STORE.values())
    if patient_id:
        items = [d for d in items if d["patient_id"] == patient_id]
    if category:
        items = [d for d in items if d["category"] == category]
    if status:
        items = [d for d in items if d["status"] == status]
    items.sort(key=lambda d: d["uploaded_at"], reverse=True)
    public_items = [_public_document(d) for d in items]
    return {"items": public_items, "total": len(public_items)}


@router.get("/documents/{document_id}")
async def f3_get_document(document_id: str, request: Request):
    claims = _signed_in(require_roles(request, "patient", "doctor", "admin"))

    if _use_postgres():
        with get_db_cursor() as cur:
            cur.execute("SELECT * FROM medical_documents WHERE document_id = %s", (document_id,))
            row = cur.fetchone()
            if not row or _is_foreign_patient(claims, row["patient_id"]):
                raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found")
            doc = dict(row)
            if doc.get("uploaded_at") and hasattr(doc["uploaded_at"], "isoformat"):
                doc["uploaded_at"] = doc["uploaded_at"].isoformat()
            return _public_document(doc)

    doc = _DOC_MEM_STORE.get(document_id)
    if not doc or _is_foreign_patient(claims, doc["patient_id"]):
        raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found")
    return _public_document(doc)


@router.post("/documents/{document_id}/analyze")
async def f4_analyze_lab_report(document_id: str, request: Request, background_tasks: BackgroundTasks):
    """Start (or retry) processing. Allowed only for documents in 'uploaded' or 'failed' status,
    so a reviewed document can never have its extractions replaced."""
    claims = _signed_in(require_roles(request, "doctor", "admin"))
    actor = claims.get("doctor_id") or claims["sub"]

    doc = lab_repo.get_document(document_id)
    if doc is None:
        raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found")
    if doc["status"] == "processing":
        raise AppError(409, "PROCESSING_IN_PROGRESS", "This document is already being processed")
    if doc["status"] not in ("uploaded", "failed"):
        raise AppError(409, "ALREADY_ANALYZED", "This document has already been analyzed")

    enqueue_document_processing(document_id, actor, background_tasks=background_tasks)
    return _public_document({**doc, "status": "processing", "processing_step": "queued", "error_message": None})


@router.get("/documents/{document_id}/extractions")
async def f8_list_document_extractions(document_id: str, request: Request):
    """PROPOSED endpoint (not yet in api-contract.md): extracted lab values with review state.
    Doctors and admins only, because unreviewed extractions are not patient-facing."""
    _signed_in(require_roles(request, "doctor", "admin"))
    if lab_repo.get_document(document_id) is None:
        raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found")
    items = lab_repo.list_extractions(document_id)
    return {"items": items, "total": len(items)}


def _submit_result_review(document_id: str, claims: Optional[Dict[str, Any]], req: LabReviewRequest) -> Dict[str, Any]:
    """Apply one verify / correct / flag decision to one extracted result.

    Verifying a value is NOT approving a patient-facing explanation: that is a separate gate.
    """
    if claims is None:
        # A verification must be attributable to a person, so a bare service key is not enough.
        raise AppError(403, "FORBIDDEN", "A signed-in doctor is required to review results")
    reviewer_id = claims.get("doctor_id") or claims["sub"]

    extraction = lab_repo.get_extraction(req.result_id)
    if (
        extraction is None
        or extraction["document_id"] != document_id
        or extraction["patient_id"] != req.patient_id
    ):
        raise AppError(404, "RESULT_NOT_FOUND", "Lab result not found")

    edit = None
    if req.edit is not None:
        edit = {
            "value_number": req.edit.value_number,
            "unit": (req.edit.unit or "").strip() or None,
            "low": req.edit.low,
            "high": req.edit.high,
        }
    request_dict = {
        "expected_version": req.expected_version,
        "decision": req.decision,
        "edit": edit,
        "flag_reason": (req.flag_reason or "").strip() or None,
        "acknowledge_uncertain": req.acknowledge_uncertain,
    }
    try:
        updated = apply_review(extraction, request_dict, reviewer_id, now_cairo_iso())
    except ValueError as exc:
        code = str(exc) if str(exc) in _REVIEW_ERROR_MESSAGES else "INVALID_INPUT"
        status = 409 if code in ("VERSION_CONFLICT", "ALREADY_REVIEWED") else 400
        raise AppError(status, code, _REVIEW_ERROR_MESSAGES[code]) from exc

    if not lab_repo.save_review(req.result_id, updated["review"], extraction["version"], updated["version"]):
        raise AppError(409, "VERSION_CONFLICT", _REVIEW_ERROR_MESSAGES["VERSION_CONFLICT"])

    saved = lab_repo.get_extraction(req.result_id)
    try:
        lab_repo.sync_observation(saved)
    except Exception as exc:
        # The decision is already saved and the lab tables are the source of truth, so a failed mirror
        # into the shared `observations` table must not turn it into a 500. It must not be silent either.
        # Log the result id and the error class only: never values, names or the exception text.
        logger.warning("observation sync failed for result %s (%s)", req.result_id, type(exc).__name__)
    lab_repo.refresh_document_status(document_id)
    StoreRepository.write_audit(
        actor=reviewer_id,
        action=_REVIEW_AUDIT_ACTIONS[req.decision],
        workflow_id="lab-review",
        entity_type="lab_result",
        entity_id=req.result_id,
    )
    return saved


@router.post("/labs/{document_id}/review")
async def f5_submit_lab_review(document_id: str, request: Request, body: Dict[str, Any] = Body(...)):
    claims = require_roles(request, "doctor", "admin")
    try:
        # The old batch shape ({"decisions": [...]}) was removed: it skipped the version check,
        # the uncertainty gate and the plausibility check. It now fails validation (extra=forbid).
        review_req = LabReviewRequest.model_validate(body)
    except ValidationError as exc:
        raise AppError(400, "INVALID_INPUT", "The review request is not valid.") from exc
    return _submit_result_review(document_id, claims, review_req)


# F6 (explanations) lives in routes/lab_explanations.py.


def _require_patient_scope(claims: Optional[Dict[str, Any]], patient_id: str) -> None:
    """A signed-in patient may only read their own data. Doctors and admins may read any patient.
    The bare service key is refused: the web proxy adds it to logged-out requests too."""
    claims = _signed_in(claims)
    if _is_foreign_patient(claims, patient_id):
        raise AppError(403, "FORBIDDEN", "You can only view your own results")


def _validated_observations(patient_id: str) -> List[Dict[str, Any]]:
    """The ONLY source for charts and explanations: doctor-verified values, newest last.

    Pending, corrected-but-unverified, flagged and unacknowledged-uncertain values are excluded by
    select_validated_observations(), so they can never be charted even if a verified value is stored.
    """
    observations = select_validated_observations(lab_repo.list_patient_extractions(patient_id))
    return sorted(observations, key=lambda row: (row["observed_on"], row["result_id"]))


@router.get("/patients/{patient_id}/lab-observations")
async def f9_get_validated_lab_observations(patient_id: str, request: Request):
    """PROPOSED endpoint (not yet in api-contract.md): doctor-validated lab observations of one patient."""
    claims = require_roles(request, "patient", "doctor", "admin")
    _require_patient_scope(claims, patient_id)
    items = _validated_observations(patient_id)
    return {"items": items, "total": len(items)}


@router.get("/patients/{patient_id}/lab-trends")
async def f7_get_lab_trends(patient_id: str, request: Request, test: Optional[str] = None):
    """One test's validated history. Mixed units are refused instead of guessed or converted."""
    claims = require_roles(request, "patient", "doctor", "admin")
    _require_patient_scope(claims, patient_id)
    test_key = (test or "").strip()
    if not test_key:
        raise AppError(400, "INVALID_INPUT", "The 'test' query parameter is required")

    series = [row for row in _validated_observations(patient_id) if row["canonical_test_key"] == test_key]
    if series and not can_chart_as_one_series(series):
        raise AppError(
            409,
            "UNIT_MISMATCH",
            "This test was recorded in different units, so it cannot be shown as one trend.",
        )
    return {"canonical_test_key": test_key, "items": series, "total": len(series)}
