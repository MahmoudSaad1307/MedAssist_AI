"""Suggest a category for an uploaded medical document (synthetic data only).

Categories (gateway spelling): laboratory, imaging, medication, clinical-history.

Order of work (same idea as extraction.py):
  1. Rules first: weighted keyword signals (English and Arabic) plus the number of lab-style result rows
     (a value with a reference range). A category is accepted only when it clearly leads.
  2. If the rules cannot decide, the LLM is asked as a fallback with a strict JSON schema, temperature 0 and
     only the first ~1500 characters of page 1 (minimal text). An AI suggestion is ALWAYS marked uncertain and
     its confidence is capped, so a person confirms it.
  3. If nothing decides, the category is None. A category is never forced.

This module only SUGGESTS. It never changes the category the user chose and never touches the database:
the caller decides what to store. The result holds scores and labels only, never report text.
"""
from __future__ import annotations

import re
from dataclasses import dataclass
from typing import Any, Dict, Optional, Pattern, Sequence, Tuple

from clients.ollama_client import generate_llm_completion
from core.errors import AppError
from services.medical_records.extraction import parse_lab_lines
from services.medical_records.text_extraction import PageText

CATEGORIES: Tuple[str, ...] = ("laboratory", "imaging", "medication", "clinical-history")

MIN_RULE_SCORE = 3   # the leading category needs at least this much evidence ...
MIN_MARGIN = 3       # ... and must lead the runner-up by at least this much
MAX_SCAN_CHARS = 30000
MAX_AI_CHARS = 1500
MIN_TEXT_CHARS = 20
AI_CONFIDENCE_CAP = 0.79  # below 0.8: a person must confirm, same policy as LLM-structured lab rows

RULES_MODEL = "rule-classifier"
RULES_PROMPT_VERSION = "doc_rules_v1"
AI_PROMPT_VERSION = "doc_classify_v1"
AI_WORKFLOW_ID = "document_classify"

_Signal = Tuple[Pattern[str], int]


def _signals(*items: Tuple[str, int]) -> Tuple[_Signal, ...]:
    return tuple((re.compile(pattern, re.IGNORECASE), weight) for pattern, weight in items)


# Each pattern counts once, however often it appears.
SIGNALS: Dict[str, Tuple[_Signal, ...]] = {
    "laboratory": _signals(
        (r"\breference (?:range|interval)s?\b", 3),
        (r"\blab(?:oratory)? (?:report|results?|tests?)\b", 3),
        (r"\bspecimen\b", 2),
        (r"\bcomplete blood count\b|\bcbc\b", 3),
        (r"\bh(?:a)?emoglobin\b", 2),
        (r"\bglucose\b", 2),
        (r"\bhba1c\b", 2),
        (r"\bcreatinine\b", 2),
        (r"\bcholesterol\b", 2),
        (r"\btsh\b", 2),
        (r"\bwhite blood cells?\b|\bwbc\b", 2),
        (r"\bplatelets?\b", 2),
        (r"\burinalysis\b", 2),
        (r"\bserum\b", 1),
        ("تحليل", 2),
        ("المعمل|المختبر", 2),
        ("صورة دم", 3),
        ("هيموجلوبين", 2),
        ("السكر", 2),
        ("كوليسترول", 2),
        ("المعدل الطبيعي|القيم المرجعية", 3),
    ),
    "imaging": _signals(
        (r"\bx-?\s?rays?\b", 3),
        (r"\bradiograph\w*", 3),
        (r"\bradiolog\w*", 3),
        (r"\bct\b", 3),
        (r"\bcomputed tomography\b", 3),
        (r"\bmri\b", 3),
        (r"\bmagnetic resonance\b", 3),
        (r"\bultrasound\b|\bsonograph\w*", 3),
        (r"\bmammogra\w*", 3),
        (r"\bechocardiogra\w*", 3),
        (r"\bdoppler\b", 2),
        (r"\bno acute (?:cardiopulmonary|intracranial)\b", 3),
        (r"\bopacit\w+", 2),
        (r"\beffusion\b", 2),
        (r"\bfindings\b", 1),
        (r"\bimpression\b", 1),
        (r"\btechnique\b", 1),
        (r"\bcontrast\b", 1),
        (r"\blesions?\b", 1),
        ("أشعة|اشعة", 3),
        ("رنين مغناطيسي", 3),
        ("مقطعية", 3),
        ("موجات صوتية|سونار", 3),
        ("الانطباع", 1),
        ("الموجودات", 1),
    ),
    "medication": _signals(
        (r"\bprescription\b", 3),
        (r"\brx\b", 3),
        (r"\bmedication list\b", 3),
        (r"\b(?:once|twice|three times|four times) (?:a )?daily\b", 3),
        (r"\bdispense\b|\brefills?\b", 2),
        (r"\btablets?\b|\bcapsules?\b|\bsyrup\b", 2),
        (r"\b(?:bid|tid|qid|prn)\b", 2),
        (r"\bpharmacy\b", 2),
        (r"\bdosage\b|\bdose\b", 1),
        ("روشتة|وصفة طبية", 3),
        ("مرة يوميا|مرتين يوميا|ثلاث مرات يوميا", 3),
        ("أقراص|قرص|كبسولة", 2),
        ("صيدلية", 2),
        ("جرعة", 1),
    ),
    "clinical-history": _signals(
        (r"\bchief complaint\b", 3),
        (r"\bhistory of present illness\b|\bhpi\b", 3),
        (r"\bpast medical history\b|\bpmh\b", 3),
        (r"\breview of systems\b", 3),
        (r"\bdischarge summary\b", 3),
        (r"\bprogress note\b|\bvisit note\b|\bclinic note\b", 3),
        (r"\bmedical history\b", 2),
        (r"\bfamily history\b|\bsocial history\b|\bsurgical history\b", 2),
        (r"\bphysical exam(?:ination)?\b", 2),
        (r"\bassessment\b", 2),
        (r"\bdiagnos(?:is|es)\b", 2),
        (r"\bvital signs\b", 2),
        (r"\bpresented with\b|\bcomplains? of\b", 1),
        (r"\ballerg(?:y|ies)\b", 1),
        ("الشكوى الرئيسية", 3),
        ("التاريخ المرضي", 3),
        ("ملخص الخروج", 3),
        ("التشخيص", 2),
        ("الفحص السريري", 2),
        ("العلامات الحيوية", 2),
    ),
}

# "500 mg", "5 ml". The lookahead keeps "95 mg/dL" (a lab unit) from counting as a drug dose.
_DOSE = re.compile(r"\b\d+(?:[.,]\d+)?\s?(?:mg|mcg|ml|iu|units?)(?![\w/])", re.IGNORECASE)
MAX_DOSE_SCORE = 3
MAX_LAB_ROW_SCORE = 9  # three rows with a reference range

LLM_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "category": {"type": "string", "enum": [*CATEGORIES, "unknown"]},
        "confidence": {"type": ["number", "null"]},
    },
    "required": ["category"],
}
LLM_SYSTEM_PROMPT = (
    "You sort a medical document into exactly one category: laboratory (lab test results), imaging "
    "(X-ray, CT, MRI, ultrasound reports), medication (prescriptions, medication lists) or clinical-history "
    "(visit notes, history, discharge summaries). Reply with JSON only. If you are not sure, answer unknown. "
    "Never interpret results and never give medical advice."
)


@dataclass(frozen=True)
class Classification:
    category: Optional[str]  # None = could not decide; never forced
    source: str  # "rule" | "ai" | "none"
    confidence: float
    uncertain: bool  # True for every AI suggestion and for "could not decide"
    scores: Dict[str, int]
    model: str
    prompt_version: str
    ai_attempted: bool = False


def _normalise(pages: Sequence[PageText]) -> str:
    text = "\n".join(page.text for page in pages)[:MAX_SCAN_CHARS]
    return re.sub(r"\s+", " ", text)


def _lab_row_score(pages: Sequence[PageText]) -> int:
    """Result rows that carry a numeric reference range are strong lab evidence.

    The range must contain a digit, so a drug line like "Metformin 500 mg; take with food" does not count.
    """
    rows = 0
    for page in pages:
        for candidate in parse_lab_lines(page):
            range_text = candidate.get("reference_range_text") or ""
            if re.search(r"\d", range_text):
                rows += 1
    return min(rows * 3, MAX_LAB_ROW_SCORE)


def score_categories(pages: Sequence[PageText]) -> Dict[str, int]:
    text = _normalise(pages)
    scores = {
        category: sum(weight for pattern, weight in signals if pattern.search(text))
        for category, signals in SIGNALS.items()
    }
    scores["laboratory"] += _lab_row_score(pages)
    scores["medication"] += min(len(_DOSE.findall(text)), MAX_DOSE_SCORE)
    return scores


def _decide(scores: Dict[str, int]) -> Optional[Tuple[str, float]]:
    ranked = sorted(scores.items(), key=lambda item: (-item[1], item[0]))
    (top_category, top), (_, second) = ranked[0], ranked[1]
    margin = top - second
    if top < MIN_RULE_SCORE or margin < MIN_MARGIN:
        return None
    confidence = min(0.95, 0.70 + 0.03 * (margin - MIN_MARGIN))
    return top_category, round(confidence, 3)


def _sample_text(pages: Sequence[PageText]) -> str:
    """Minimal text for the AI: the start of page 1 only."""
    if not pages:
        return ""
    return pages[0].text.strip()[:MAX_AI_CHARS]


async def _llm_category(text: str) -> Tuple[Optional[str], float, str, str]:
    response = await generate_llm_completion(
        workflow_id=AI_WORKFLOW_ID,
        prompt_version=AI_PROMPT_VERSION,
        system_prompt=LLM_SYSTEM_PROMPT,
        user_prompt="Which category is this document?\n\n" + text,
        response_schema=LLM_SCHEMA,
        temperature=0.0,
    )
    output = response["output"] if isinstance(response["output"], dict) else {}
    category = output.get("category")
    if category not in CATEGORIES:  # "unknown" or anything unexpected: no suggestion
        category = None
    reported = output.get("confidence")
    confidence = min(float(reported), AI_CONFIDENCE_CAP) if isinstance(reported, (int, float)) else AI_CONFIDENCE_CAP
    return category, confidence, response["model"], response["prompt_version"]


async def classify_document(pages: Sequence[PageText]) -> Classification:
    """Return a suggestion for the document. Never raises for AI problems and never forces a category."""
    scores = score_categories(pages)
    decided = _decide(scores)
    if decided is not None:
        category, confidence = decided
        return Classification(category, "rule", confidence, False, scores, RULES_MODEL, RULES_PROMPT_VERSION)

    sample = _sample_text(pages)
    if len(sample) < MIN_TEXT_CHARS:
        return Classification(None, "none", 0.0, True, scores, RULES_MODEL, RULES_PROMPT_VERSION)

    try:
        category, confidence, model, prompt_version = await _llm_category(sample)
    except AppError:
        return Classification(None, "none", 0.0, True, scores, RULES_MODEL, RULES_PROMPT_VERSION, ai_attempted=True)
    if category is None:
        return Classification(None, "none", 0.0, True, scores, model, prompt_version, ai_attempted=True)
    return Classification(category, "ai", confidence, True, scores, model, prompt_version, ai_attempted=True)
