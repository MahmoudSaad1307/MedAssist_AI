from typing import Any, Dict, List, Literal, Optional

from fastapi import APIRouter, Request
from pydantic import BaseModel, ConfigDict, Field

from core.errors import AppError
from core.security import require_roles
from repositories.store import StoreRepository
from routes.documents import _require_patient_scope, _validated_observations
from services.medical_records import explanation_repository as repo
from services.medical_records import repository as lab_repo
from services.medical_records.explanations import (
    MAX_TEXT_LENGTH,
    WORKFLOW_ID,
    build_explanation,
    observation_fingerprint,
    to_wire,
)

router = APIRouter(prefix="/api", tags=["Lab explanations (F6, proposed)"])


class ExplainRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(min_length=1)
    language: Literal["ar", "en"] = "ar"
    document_id: Optional[str] = None  # optional echo of the path value; must match when sent


class ExplanationDecisionBody(BaseModel):
    """approve = publish as written. edit = replace the text, then approve in ONE step (S4 convention).
    reject = needs a reason."""

    model_config = ConfigDict(extra="forbid")

    decision: Literal["approve", "edit", "reject"]
    reason: Optional[str] = None
    edited_text: Optional[str] = None


def _doctor_id(claims: Optional[Dict[str, Any]]) -> str:
    if claims is None:
        # A bare service key is not a person. Drafts and decisions must be attributable.
        raise AppError(403, "FORBIDDEN", "A signed-in user is required")
    return claims.get("doctor_id") or claims["sub"]


def _document_observations(patient_id: str, document_id: str) -> List[Dict[str, Any]]:
    """Doctor-verified observations of ONE document. Nothing else may reach an explanation."""
    return [obs for obs in _validated_observations(patient_id) if obs["document_id"] == document_id]


def _require_document(document_id: str, patient_id: str) -> None:
    document = lab_repo.get_document(document_id)
    if document is None or document["patient_id"] != patient_id:
        raise AppError(404, "DOCUMENT_NOT_FOUND", f"Document '{document_id}' not found")


@router.post("/labs/{document_id}/explain")
async def f6_generate_lab_explanation(document_id: str, request: Request, body: ExplainRequest):
    """Create (or reuse) a DRAFT explanation from verified results and retrieved sources only."""
    claims = require_roles(request, "doctor", "admin")
    actor = _doctor_id(claims)
    if body.document_id is not None and body.document_id != document_id:
        raise AppError(400, "INVALID_INPUT", "document_id does not match the request path")
    _require_document(document_id, body.patient_id)

    observations = _document_observations(body.patient_id, document_id)
    fingerprint = observation_fingerprint(observations)

    drafts = repo.list_drafts(body.patient_id, document_id, body.language)
    latest = drafts[0] if drafts else None
    if (
        latest is not None
        and latest["review_status"] in ("pending", "approved")
        and latest["observation_fingerprint"] == fingerprint
    ):
        return to_wire(latest)  # nothing changed: do not create duplicate drafts

    built = await build_explanation(observations, body.language)
    draft = repo.create_draft(
        patient_id=body.patient_id,
        document_id=document_id,
        language=body.language,
        text=built["text"],
        sources=built["sources"],
        observation_fingerprint=fingerprint,
        model=built["model"],
        prompt_version=built["prompt_version"],
        created_by=actor,
    )
    StoreRepository.write_audit(
        actor=actor,
        action="lab_explanation_drafted",
        workflow_id=WORKFLOW_ID,
        entity_type="lab_explanation",
        entity_id=draft["explanation_id"],
        model=built["model"],
        prompt_version=built["prompt_version"],
    )
    return to_wire(draft)


@router.get("/labs/{document_id}/explanation")
async def f6_get_lab_explanation(
    document_id: str,
    request: Request,
    patient_id: str,
    language: Literal["ar", "en"] = "ar",
):
    """Latest explanation, or null.

    Doctors/admins see the latest draft in any state. A patient gets only an APPROVED explanation whose
    verified values have not changed since; otherwise 403 CONTENT_NOT_APPROVED (or null if none exists).
    """
    claims = require_roles(request, "patient", "doctor", "admin")
    if claims is None:
        raise AppError(403, "FORBIDDEN", "A signed-in user is required")
    _require_patient_scope(claims, patient_id)
    _require_document(document_id, patient_id)

    drafts = repo.list_drafts(patient_id, document_id, language)
    if not drafts:
        return None
    if claims.get("role") in ("doctor", "admin"):
        return to_wire(drafts[0])

    current = observation_fingerprint(_document_observations(patient_id, document_id))
    for draft in drafts:
        if draft["review_status"] == "approved" and draft["observation_fingerprint"] == current:
            return to_wire(draft)
    raise AppError(403, "CONTENT_NOT_APPROVED", "This explanation has not been approved by a doctor yet.")


@router.post("/lab-explanations/{explanation_id}/decision")
async def f6_decide_lab_explanation(explanation_id: str, request: Request, body: ExplanationDecisionBody):
    claims = require_roles(request, "doctor", "admin")
    reviewer = _doctor_id(claims)

    reason = (body.reason or "").strip() or None
    edited_text = (body.edited_text or "").strip() or None
    if body.decision == "reject" and reason is None:
        raise AppError(400, "INVALID_INPUT", "A reason is required to reject an explanation")
    if body.decision == "edit" and (edited_text is None or len(edited_text) > MAX_TEXT_LENGTH):
        raise AppError(400, "INVALID_INPUT", "edited_text is required and must not be too long")
    if body.decision != "edit" and edited_text is not None:
        raise AppError(400, "INVALID_INPUT", "edited_text is only allowed with decision 'edit'")

    draft = repo.get_draft(explanation_id)
    if draft is None:
        raise AppError(404, "EXPLANATION_NOT_FOUND", "Explanation not found")
    if draft["review_status"] != "pending":
        raise AppError(409, "ALREADY_REVIEWED", "This explanation has already been reviewed")

    if body.decision != "reject":
        current = observation_fingerprint(_document_observations(draft["patient_id"], draft["document_id"]))
        if current != draft["observation_fingerprint"]:
            raise AppError(
                409,
                "EXPLANATION_STALE",
                "The verified results changed after this draft was written. Generate a new draft.",
            )

    status = "rejected" if body.decision == "reject" else "approved"
    if not repo.decide_draft(
        explanation_id, status=status, reviewer_id=reviewer, reason=reason, edited_text=edited_text
    ):
        raise AppError(409, "ALREADY_REVIEWED", "This explanation has already been reviewed")

    action = {"approve": "approved", "edit": "edited", "reject": "rejected"}[body.decision]
    StoreRepository.write_audit(
        actor=reviewer,
        action=f"lab_explanation_{action}",
        workflow_id=WORKFLOW_ID,
        entity_type="lab_explanation",
        entity_id=explanation_id,
    )
    decided = repo.get_draft(explanation_id)
    if decided is None:
        raise AppError(500, "INTERNAL_ERROR", "An unexpected internal error occurred")
    return {"explanation": to_wire(decided)}
