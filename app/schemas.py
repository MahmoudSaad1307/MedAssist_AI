"""Request bodies (one model per contract endpoint).

Fields are deliberately loose (mostly optional) so that the *service* layer can answer
with the exact contract error code (e.g. INVALID_DATE_RANGE, UNSUPPORTED_LANGUAGE)
instead of a generic validation error. The examples are copied from api-contract.md,
so Swagger's "Try it out" is pre-filled with a working request.
"""
from __future__ import annotations

from typing import Any, Optional

from pydantic import BaseModel, ConfigDict


def _model(example: dict) -> ConfigDict:
    return ConfigDict(extra="ignore", json_schema_extra={"examples": [example]})


# ---------------------------------------------------------------- Mazen




























# ---------------------------------------------------------------- Nourhan
class SearchFilters(BaseModel):
    model_config = ConfigDict(extra="ignore")
    organization: Optional[str] = None
    topic: Optional[str] = None
    year_from: Optional[int] = None


class KnowledgeSearchIn(BaseModel):
    model_config = _model({"query": "What does a high HbA1c mean?", "language": "en",
                           "filters": {"organization": None, "topic": None, "year_from": None}, "top_k": 5})
    query: Optional[str] = None
    language: Optional[str] = None
    filters: Optional[SearchFilters] = None
    top_k: Optional[int] = None


class DocumentCreateIn(BaseModel):
    model_config = _model({"file_url": "http://127.0.0.1:8000/files/uploads/REPLACE_ME_synthetic_hba1c_guide_en.txt",
                           "original_filename": "synthetic_hba1c_guide_en.txt",
                           "title": "Synthetic HbA1c patient guide", "organization": "MedAssist Demo",
                           "year": 2026, "topic": "diabetes", "language": "en", "uploaded_by": "user_001"})
    file_url: Optional[str] = None
    original_filename: Optional[str] = None
    title: Optional[str] = None
    organization: Optional[str] = None
    year: Optional[int] = None
    topic: Optional[str] = None
    language: Optional[str] = None
    uploaded_by: Optional[str] = None


class DocumentListIn(BaseModel):
    model_config = _model({"status": None, "topic": None, "limit": 50})
    status: Optional[str] = None
    topic: Optional[str] = None
    limit: Optional[int] = None


class DocumentIdIn(BaseModel):
    model_config = _model({"document_id": "kdoc_0001"})
    document_id: Optional[str] = None


class EducationListIn(BaseModel):
    model_config = _model({"audience": "patient", "topic": None, "language": "ar"})
    audience: Optional[str] = None
    topic: Optional[str] = None
    language: Optional[str] = None


class EducationGetIn(BaseModel):
    model_config = _model({"content_id": "edu_0001", "audience": "doctor"})
    content_id: Optional[str] = None
    audience: Optional[str] = None


class EducationGenerateIn(BaseModel):
    model_config = _model({"topic": "hba1c", "languages": ["en", "ar"], "requested_by": "user_001"})
    topic: Optional[str] = None
    languages: Optional[list[Any]] = None
    requested_by: Optional[str] = None


class EducationPendingIn(BaseModel):
    model_config = _model({"language": None, "limit": 50})
    language: Optional[str] = None
    limit: Optional[int] = None


# ---------------------------------------------------------------- Shared services
class TTSIn(BaseModel):
    model_config = _model({"text": "It is time for your evening medication.", "language": "en", "voice": None,
                           "speed": 1.0})
    text: Optional[str] = None
    language: Optional[str] = None
    voice: Optional[str] = None
    speed: Optional[float] = None


class LLMIn(BaseModel):
    model_config = _model({
        "workflow_id": "knowledge-answer", "prompt_version": "answer_v1",
        "system_prompt": "You answer only from the given passages. Output JSON only. Never invent facts.",
        "user_prompt": "Passages: [chunk_1] HbA1c shows average blood sugar. Question: What does HbA1c show?",
        "response_schema": {"type": "object",
                            "properties": {"answer": {"type": "string"}},
                            "required": ["answer"]},
        "temperature": 0.2})
    workflow_id: Optional[str] = None
    prompt_version: Optional[str] = None
    system_prompt: Optional[str] = None
    user_prompt: Optional[str] = None
    response_schema: Optional[dict[str, Any]] = None
    temperature: Optional[float] = None


class EmbedIn(BaseModel):
    model_config = _model({"texts": ["first passage", "النص الثاني"]})
    texts: Optional[list[Any]] = None


class ApprovalIn(BaseModel):
    model_config = _model({"entity_type": "education_content", "entity_id": "edu_0001", "decision": "approve",
                           "reviewer_id": "doc_003", "edited_fields": None, "reason": None})
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    decision: Optional[str] = None
    reviewer_id: Optional[str] = None
    edited_fields: Optional[dict[str, Any]] = None
    reason: Optional[str] = None


class AuditIn(BaseModel):
    model_config = _model({"actor": "user_001", "action": "education_generated", "workflow_id": "education-generate",
                           "entity_type": "education_content", "entity_id": "edu_0001", "model": "cloud-model-name",
                           "prompt_version": "explain_v1"})
    actor: Optional[str] = None
    action: Optional[str] = None
    workflow_id: Optional[str] = None
    entity_type: Optional[str] = None
    entity_id: Optional[str] = None
    model: Optional[str] = None
    prompt_version: Optional[str] = None
    patient_id: Optional[str] = None  # internal extra, see 01_schema.sql 5.5


class TranscribeIn(BaseModel):
    model_config = _model({"audio_url": "http://127.0.0.1:8000/files/uploads/REPLACE_ME.wav", "language": "en"})
    audio_url: Optional[str] = None
    language: Optional[str] = None


# ---------------------------------------------------------------- Additions
class MediaRegenerateIn(BaseModel):
    model_config = _model({"content_id": "edu_0001", "requested_by": "user_001"})
    content_id: Optional[str] = None
    requested_by: Optional[str] = None


# Bodies for the page-style REST routes where the id is in the URL






