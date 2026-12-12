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
from services.medical_records import classification
from services.medical_records import repository as repo
from services.medical_records.extraction import RULES_MODEL as LAB_RULES_MODEL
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


def _audit(
    actor: str,
    action: str,
    document_id: str,
    workflow_id: str = "document-processing",
    model: Optional[str] = None,
    prompt_version: Optional[str] = None,
) -> None:
    try:
        StoreRepository.write_audit(
            actor=actor,
            action=action,
            workflow_id=workflow_id,
            entity_type="medical_document",
            entity_id=document_id,
            model=model,
            prompt_version=prompt_version,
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


async def _classify(pages, actor: str, document_id: str) -> Optional[classification.Classification]:
    """Suggest a category. A problem here must never fail the document: no suggestion is a valid outcome."""
    try:
        suggestion = await classification.classify_document(pages)
    except Exception:
        return None
    if suggestion.ai_attempted and suggestion.model != classification.RULES_MODEL:
        _audit(
            actor,
            "medical_document_classified_by_ai",
            document_id,
            workflow_id="document-classification",
            model=suggestion.model,
            prompt_version=suggestion.prompt_version,
        )
    return suggestion


def _store_suggestion(document_id: str, suggestion: Optional[classification.Classification]) -> None:
    """Keep the suggestion beside the user's category. No decision stores NULLs, which also clears an old one."""
    decided = suggestion is not None and suggestion.category is not None
    repo.update_document(
        document_id,
        suggested_category=suggestion.category if decided else None,
        suggestion_source=suggestion.source if decided else None,
        suggestion_confidence=suggestion.confidence if decided else None,
    )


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
    if report_date is None and isinstance(doc.get("uploaded_at"), str) and len(doc["uploaded_at"]) >= 10:
        # Fall back to the upload date when the PDF has no unambiguous report date so verified
        # observations still appear in the lab explainer instead of being silently dropped.
        report_date = doc["uploaded_at"][:10]

    # The category the user chose is never changed here. The suggestion only decides whether to look for lab
    # values: a confident "laboratory" suggestion extracts them even if another category was chosen, and a
    # confident "not laboratory" suggestion stops a wrongly-filed document from failing with "no lab values".
    suggestion = await _classify(pages, actor, document_id)
    _store_suggestion(document_id, suggestion)
    confident = suggestion.category if suggestion is not None and suggestion.source == "rule" else None
    looks_like_another_category = confident is not None and confident != "laboratory"
    chosen_laboratory = doc.get("category") == "laboratory"

    if chosen_laboratory or confident == "laboratory":
        rows, model, prompt_version, ai_error = await build_lab_rows(
            pages, report_date, allow_ai=not looks_like_another_category
        )
        if rows:
            repo.replace_extractions(document_id, doc["patient_id"], rows, model, prompt_version)
            if model != LAB_RULES_MODEL:
                _audit(
                    actor,
                    "medical_document_ai_extraction",
                    document_id,
                    workflow_id="lab-report-analyzer",
                    model=model,
                    prompt_version=prompt_version,
                )
        elif chosen_laboratory and not looks_like_another_category:
            raise ProcessingFailure(ai_error or "NO_RESULTS_FOUND")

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
