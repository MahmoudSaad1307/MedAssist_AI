"""Grounded lab explanation drafts (F6).

Rules enforced here (fail closed, never "best effort"):
  * Input is doctor-verified observations ONLY (the caller passes select_validated_observations output).
  * Knowledge is searched by TEST NAME only; values and patient data never leave the gateway.
  * The model may cite only passages that were actually retrieved, and may only write numbers that appear
    in the verified observations or in the cited passages. Anything else is rejected with 502.
  * No passages for any test -> 422 NO_SOURCES_FOUND. The model's own knowledge is never used.
  * The result is a DRAFT. It reaches a patient only after a doctor approves it (explanation_repository).
"""
from __future__ import annotations

import hashlib
import re
from typing import Any, Dict, List, Set

from clients import knowledge_client
from clients.ollama_client import generate_llm_completion
from core.errors import AppError

WORKFLOW_ID = "lab-explainer"
PROMPT_VERSION = "lab_explain_v1"
MAX_TEXT_LENGTH = 4000
MAX_TESTS_PER_EXPLANATION = 25

_ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹٫", "01234567890123456789.")
_NUMBER = re.compile(r"\d+(?:\.\d+)?")
_DECIMAL_COMMA = re.compile(r"(?<=\d),(?=\d)")

_RESPONSE_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "text": {"type": "string", "minLength": 1, "maxLength": MAX_TEXT_LENGTH},
        "cited_chunk_ids": {"type": "array", "items": {"type": "string"}, "minItems": 1},
    },
    "required": ["text", "cited_chunk_ids"],
    "additionalProperties": False,
}

_SYSTEM_PROMPT = (
    "You write a short, plain-language explanation of lab results for a patient. "
    "Use ONLY the verified results and the numbered passages you are given. "
    "Do not diagnose, do not name a disease the patient has, do not suggest or change any medicine, "
    "dose or treatment, and do not invent numbers. If the passages do not cover something, leave it out. "
    "Say that the doctor will discuss the results. "
    "Return JSON with 'text' and 'cited_chunk_ids' (the chunk_id of every passage you used)."
)


def observation_fingerprint(observations: List[Dict[str, Any]]) -> str:
    """Stable hash of the verified values an explanation was written from.

    If a value is later corrected, un-verified or flagged, the fingerprint changes and the old
    explanation stops being shown to patients.
    """
    parts = sorted(
        "|".join(
            str(obs.get(key))
            for key in ("result_id", "value_number", "unit", "low", "high", "observed_on")
        )
        for obs in observations
    )
    return hashlib.sha256("\n".join(parts).encode("utf-8")).hexdigest()


def extract_numbers(text: str) -> Set[float]:
    normalized = _DECIMAL_COMMA.sub(".", text.translate(_ARABIC_DIGITS))
    return {float(match) for match in _NUMBER.findall(normalized)}


def _allowed_numbers(observations: List[Dict[str, Any]], passages: List[Dict[str, Any]]) -> Set[float]:
    allowed: Set[float] = set()
    for obs in observations:
        for key in ("value_number", "low", "high"):
            if isinstance(obs.get(key), (int, float)):
                allowed.add(float(obs[key]))
    for passage in passages:
        allowed |= extract_numbers(passage["text"])
        source = passage["source"]
        allowed.add(float(source["year"]))
        if source.get("page"):
            allowed.add(float(source["page"]))
    return allowed


def check_grounding(
    output: Any,
    retrieved: Dict[str, Dict[str, Any]],
    observations: List[Dict[str, Any]],
) -> List[Dict[str, Any]]:
    """Validate the model output and return the cited passages. Raises 502 AI_INVALID_OUTPUT otherwise."""

    def reject() -> AppError:
        # No model text or values in the message: it may be shown to users and logged.
        return AppError(502, "AI_INVALID_OUTPUT", "The explanation could not be grounded in the sources.")

    if not isinstance(output, dict):
        raise reject()
    text, cited = output.get("text"), output.get("cited_chunk_ids")
    if not isinstance(text, str) or not text.strip() or len(text) > MAX_TEXT_LENGTH:
        raise reject()
    if not isinstance(cited, list) or not cited or not all(isinstance(c, str) for c in cited):
        raise reject()
    if any(chunk_id not in retrieved for chunk_id in cited):
        raise reject()
    passages = [retrieved[chunk_id] for chunk_id in dict.fromkeys(cited)]
    allowed = _allowed_numbers(observations, passages)
    for number in extract_numbers(text):
        if not any(abs(number - candidate) < 1e-9 for candidate in allowed):
            raise reject()
    return passages


def unique_sources(passages: List[Dict[str, Any]]) -> List[Dict[str, Any]]:
    seen: Set[tuple] = set()
    sources: List[Dict[str, Any]] = []
    for passage in passages:
        source = passage["source"]
        key = (source["document_id"], source.get("page"))
        if key not in seen:
            seen.add(key)
            sources.append(dict(source))
    return sources


def _describe(obs: Dict[str, Any]) -> str:
    low, high = obs.get("low"), obs.get("high")
    reference = f"{low}-{high}" if low is not None and high is not None else "not provided"
    return (
        f"- {obs['test_name']}: {obs['value_number']} {obs['unit']} "
        f"(reference {reference}; status {obs['range_status']})"
    )


async def build_explanation(observations: List[Dict[str, Any]], language: str) -> Dict[str, Any]:
    """observations: doctor-verified only. Returns {text, sources, model, prompt_version}."""
    if not observations:
        raise AppError(409, "NO_VALIDATED_RESULTS", "There are no doctor-verified results to explain.")

    covered: List[Dict[str, Any]] = []
    retrieved: Dict[str, Dict[str, Any]] = {}
    has_sources: Dict[str, bool] = {}
    for obs in observations:
        key = obs["canonical_test_key"]
        if key not in has_sources:
            if len(has_sources) >= MAX_TESTS_PER_EXPLANATION:
                break
            passages = await knowledge_client.search(obs["test_name"], language)  # test name ONLY
            has_sources[key] = bool(passages)
            for passage in passages:
                retrieved.setdefault(passage["chunk_id"], passage)
        if has_sources[key]:
            covered.append(obs)

    if not covered:
        raise AppError(422, "NO_SOURCES_FOUND", "No trusted sources were found for these results.")

    passage_block = "\n".join(
        f"[{chunk_id}] ({p['source']['organization']} {p['source']['year']}): {p['text']}"
        for chunk_id, p in retrieved.items()
    )
    user_prompt = (
        f"Target language: {language}\n"
        "Verified results:\n" + "\n".join(_describe(o) for o in covered) + "\n"
        f"Passages:\n{passage_block}"
    )
    completion = await generate_llm_completion(
        workflow_id=WORKFLOW_ID,
        prompt_version=PROMPT_VERSION,
        system_prompt=_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        response_schema=_RESPONSE_SCHEMA,
        temperature=0.1,
    )
    cited_passages = check_grounding(completion["output"], retrieved, covered)
    return {
        "text": completion["output"]["text"].strip(),
        "sources": unique_sources(cited_passages),
        "model": completion["model"],
        "prompt_version": completion["prompt_version"],
    }


def to_wire(draft: Dict[str, Any]) -> Dict[str, Any]:
    """Exact shape of the frontend ExplanationSchema (strict: no extra keys)."""
    return {
        "explanation_id": draft["explanation_id"],
        "patient_id": draft["patient_id"],
        "document_id": draft["document_id"],
        "language": draft["language"],
        "text": draft["text"],
        "sources": draft["sources"],
        "review_status": draft["review_status"],
        "reviewed_by": draft.get("reviewed_by"),
        "reviewed_at": draft.get("reviewed_at"),
    }
