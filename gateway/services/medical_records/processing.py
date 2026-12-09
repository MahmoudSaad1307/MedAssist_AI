"""Background processing of an uploaded medical document (replaces the n8n document-processing flow).

    uploaded|failed --claim--> processing --> needs-review   (or failed, with a safe message)

Rules:
  * Only one run per document: claim_document() is atomic.
  * Failures store a short, fixed message. Exception text, file names and report content never go
    into error_message, audit records or logs.
  * Non-laboratory documents get their text stored and stop at needs-review with no extracted rows.
  * Nothing here verifies a value: extracted rows are always created unreviewed.
"""
from __future__ import annotations

import asyncio
from typing import Any, Dict, Optional

from clients.storage_client import download_object
from core.errors import AppError
from repositories.store import StoreRepository
from services.medical_records import repository as repo
from services.medical_records.extraction import build_lab_rows, detect_report_date
from services.medical_records.text_extraction import ExtractionError, extract_pages

ERROR_MESSAGES: Dict[str, str] = {
    "FILE_NOT_FOUND": "The stored file could not be found.",
    "STORAGE_UNAVAILABLE": "The file storage is unavailable. Try again later.",
    "UNSUPPORTED_FILE_TYPE": "The file could not be read as a PDF or an image.",
    "TOO_MANY_PAGES": "The document has too many pages to process.",
    "PDF_TEXT_UNAVAILABLE": "Reading PDF text is not available on this server.",
    "OCR_UNAVAILABLE": "Text recognition is not available for this file.",
    "NO_TEXT_FOUND": "No readable text was found in this file.",
    "NO_RESULTS_FOUND": "No lab values could be read from this document.",
    "AI_UNAVAILABLE": "The AI service is unavailable. Try again later.",
    "INTERNAL_ERROR": "Processing failed. Try again later.",
}
CLAIMABLE_STATUSES = ("uploaded", "failed")


class ProcessingFailure(Exception):
    def __init__(self, code: str):
        super().__init__(code)
        self.code = code if code in ERROR_MESSAGES else "INTERNAL_ERROR"


def _audit(actor: str, action: str, document_id: str) -> None:
    try:
        StoreRepository.write_audit(
            actor=actor,
            action=action,
            workflow_id="document-processing",
            entity_type="medical_document",
            entity_id=document_id,
        )
    except Exception:  # an audit problem must never change the processing result
        pass


def _fail(document_id: str, actor: str, code: str) -> None:
    repo.update_document(
        document_id,
        status="failed",
        processing_step="failed",
        error_message=ERROR_MESSAGES.get(code, ERROR_MESSAGES["INTERNAL_ERROR"]),
    )
    _audit(actor, "medical_document_processing_failed", document_id)


async def _download(object_path: str):
    try:
        return await download_object(object_path)
    except AppError as exc:
        raise ProcessingFailure("FILE_NOT_FOUND" if exc.code == "FILE_NOT_FOUND" else "STORAGE_UNAVAILABLE") from exc


async def _run(doc: Dict[str, Any], actor: str) -> None:
    document_id = doc["document_id"]
    data, fetched_type = await _download(doc["object_path"])
    mime_type = doc.get("mime_type") or fetched_type

    repo.update_document(document_id, processing_step="reading_text")
    try:
        pages = await asyncio.to_thread(extract_pages, data, mime_type)
    except ExtractionError as exc:
        raise ProcessingFailure(exc.code) from exc

    repo.replace_pages(
        document_id,
        [{"page_number": p.page_number, "text": p.text, "source": p.source} for p in pages],
    )
    repo.update_document(document_id, page_count=len(pages), processing_step="extracting_values")
    report_date = detect_report_date(pages)

    if doc.get("category") == "laboratory":
        rows, model, prompt_version, ai_error = await build_lab_rows(pages, report_date)
        if not rows:
            raise ProcessingFailure(ai_error or "NO_RESULTS_FOUND")
        repo.replace_extractions(document_id, doc["patient_id"], rows, model, prompt_version)

    repo.update_document(
        document_id,
        status="needs-review",
        processing_step="ready",
        error_message=None,
        report_date=report_date,
    )
    _audit(actor, "medical_document_processed", document_id)


async def process_document(document_id: str, actor: str = "system") -> None:
    """Entry point for FastAPI BackgroundTasks. Never raises."""
    doc: Optional[Dict[str, Any]] = repo.claim_document(document_id, CLAIMABLE_STATUSES)
    if doc is None:
        return  # missing, already running, or already analysed
    try:
        await _run(doc, actor)
    except ProcessingFailure as exc:
        code = exc.code
    except Exception:
        code = "INTERNAL_ERROR"
    else:
        return
    try:
        _fail(document_id, actor, code)
    except Exception:  # storage down: nothing more can be recorded; never raise from a background task
        pass
