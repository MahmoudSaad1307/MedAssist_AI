"""One table that maps every contract endpoint to its Python handler.

`webhook_path` is the n8n webhook path from the contract. In this Python version each one
is served as   POST /webhook/<webhook_path>   with exactly the contract's input/output JSON,
so the gateway can point at this app instead of n8n without changing anything else.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from pydantic import BaseModel

from app import schemas as s
from app.services import education, gateway, knowledge


@dataclass(frozen=True)
class Endpoint:
    key: str
    webhook_path: str
    handler: Callable[[dict], dict]
    model: type[BaseModel]
    status: int
    summary: str
    tag: str


ENDPOINTS: list[Endpoint] = [
    # Nourhan -----------------------------------------------------------------
    Endpoint("N1", "knowledge-search", knowledge.search, s.KnowledgeSearchIn, 200,
             "N1 Search the knowledge base", "Nourhan - knowledge"),
    Endpoint("N2", "knowledge-documents-create", knowledge.create_document, s.DocumentCreateIn, 202,
             "N2 Start processing an uploaded document (202, continues in background)", "Nourhan - knowledge"),
    Endpoint("N3", "knowledge-documents-list", knowledge.list_documents, s.DocumentListIn, 200,
             "N3 List documents", "Nourhan - knowledge"),
    Endpoint("N4", "knowledge-documents-get", knowledge.get_document, s.DocumentIdIn, 200,
             "N4 Get one document's status", "Nourhan - knowledge"),
    Endpoint("N5", "knowledge-documents-delete", knowledge.delete_document, s.DocumentIdIn, 200,
             "N5 Delete a document (and its vectors)", "Nourhan - knowledge"),
    Endpoint("N6", "knowledge-documents-reingest", knowledge.reingest_document, s.DocumentIdIn, 202,
             "N6 Process a document again", "Nourhan - knowledge"),
    Endpoint("N7", "education-list", education.list_content, s.EducationListIn, 200,
             "N7 List educational content", "Nourhan - education"),
    Endpoint("N8", "education-get", education.get_content, s.EducationGetIn, 200,
             "N8 Get one educational content item", "Nourhan - education"),
    Endpoint("N9", "education-generate", education.generate_content, s.EducationGenerateIn, 201,
             "N9 Generate educational content (from sources only)", "Nourhan - education"),
    Endpoint("N10", "education-pending-list", education.pending_list, s.EducationPendingIn, 200,
             "N10 List content waiting for doctor review", "Nourhan - education"),
    # Additions (not in contract v0.1 - see CONTRACT_NOTES.md) ----------------
    Endpoint("X1", "knowledge-answer", knowledge.answer, s.KnowledgeSearchIn, 200,
             "ADDITION Grounded answer with citations (doctor assistant)", "Additions"),
    Endpoint("X2", "education-media", education.regenerate_media, s.MediaRegenerateIn, 200,
             "ADDITION Create the image and audio of one education item again", "Additions"),
]

# Shared services S1-S6 (contract Part 5) are served at /api/<name> only.
SERVICES: list[Endpoint] = [
    Endpoint("S1", "tts", gateway.tts_service, s.TTSIn, 200, "S1 Text to speech", "Shared services"),
    Endpoint("S2", "llm", gateway.llm_service, s.LLMIn, 200, "S2 AI model (LLM), audited", "Shared services"),
    Endpoint("S3", "embed", gateway.embed_service, s.EmbedIn, 200, "S3 Embeddings", "Shared services"),
    Endpoint("S4", "approvals", gateway.approvals_service, s.ApprovalIn, 200,
             "S4 Approve / edit / reject (Karim's gate)", "Shared services"),
    Endpoint("S5", "audit", gateway.audit_service, s.AuditIn, 200, "S5 Audit log", "Shared services"),
    Endpoint("S6", "transcribe", gateway.transcribe_service, s.TranscribeIn, 200,
             "S6 Speech to text", "Shared services"),
]

BY_KEY = {e.key: e for e in ENDPOINTS + SERVICES}
