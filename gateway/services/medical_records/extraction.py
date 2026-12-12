"""Turn report text into lab-result rows (synthetic data only).

Order of work:
  1. A deterministic line parser reads rows like "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0".
  2. Only if the parser finds nothing, the LLM is asked to structure the text (fallback).
  3. EVERY candidate, from either source, goes through validate_extraction_candidate(): the source
     excerpt must appear literally in the page text, so an invented row cannot pass silently.
     Invalid or low-confidence candidates are kept and marked uncertain, never dropped or "fixed".

Confidence policy (a proposal for the team; values are constants below):
  * selectable PDF text, parsed by rules      -> 0.90  (not uncertain on its own)
  * OCR text, parsed by rules                 -> 0.75  (below 0.8, so a doctor must acknowledge)
  * LLM-structured rows                       -> capped at 0.79 (always need acknowledgement)
"""
from __future__ import annotations

import re
from datetime import date
from typing import Any, Dict, List, Optional, Sequence, Tuple

from clients.ollama_client import generate_llm_completion
from core.errors import AppError
from services.medical_records.lab_logic import (
    normalize_unit,
    parse_reference_range,
    validate_extraction_candidate,
)
from services.medical_records.text_extraction import PageText

TEXT_CONFIDENCE = 0.90
OCR_CONFIDENCE = 0.75
LLM_CONFIDENCE_CAP = 0.79
MAX_LINE_CHARS = 200
LLM_PROMPT_VERSION = "lab_extract_v1"
RULES_MODEL = "rule-parser"
RULES_PROMPT_VERSION = "lab_rules_v1"

_VALUE = r"[<>]?\d+(?:[.,]\d+)?"
# An abnormal-result marker printed between the value and the unit ("TSH 6.2 H mIU/L"). It is skipped, never
# interpreted: the range status is always computed from the numbers. It only counts as a marker when more text
# follows it, so "13.8 H" at the end of a line is left as it was. A lone "L" is NOT treated as a marker because
# it is also a real unit (litre); guessing there could silently drop a unit.
_FLAG = r"(?:\s+(?P<flag>(?:HH|LL|H|high|low|critical|\*)(?=\s|;|\(|,)))?"
# A range printed straight after the unit with no ";", "(" or "," in front ("Sodium 140 mmol/L 135 - 145").
_BARE_RANGE = r"[<>]=?\s*\d+(?:[.,]\d+)?|\d+(?:[.,]\d+)?\s*(?:-|\u2013|to)\s*\d+(?:[.,]\d+)?"
_NUMERIC_LINE = re.compile(
    r"^\s*(?P<name>[^\W\d_][^;|]*?)\s*[:\-]?\s+(?P<value>" + _VALUE + r")(?=\s|;|$)"
    + _FLAG
    + r"(?:\s+(?P<unit>(?!(?:ref|range|normal)\b)[^\s;(),]+))?"
    r"(?:\s*[;(,]\s*(?:(?:reference|ref|range|normal)\s*[:\-]?\s*)?(?P<range>[^)]*?)\s*\)?"
    r"|\s+(?P<bare_range>" + _BARE_RANGE + r"))?\s*$",
    re.IGNORECASE,
)
_QUALITATIVE_WORDS = (
    r"(?:non[- ]?reactive|not detected|negative|positive|detected|reactive|trace|normal|abnormal|present|absent)"
)
_QUALITATIVE_LINE = re.compile(
    r"^\s*(?P<name>[^\W\d_][^;|:]*?)\s*[:\-]?\s+(?P<value>" + _QUALITATIVE_WORDS + r")\s*$",
    re.IGNORECASE,
)
_LABELLED_DATE = re.compile(
    r"(?:report(?:ed)?|collection|collected|sample|specimen)\s*(?:date)?\s*[:\-]?\s*"
    r"(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})",
    re.IGNORECASE,
)
_ANY_DATE = re.compile(
    r"\b(\d{4}[-/]\d{2}[-/]\d{2}|\d{1,2}[-/]\d{1,2}[-/]\d{4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4}|\d{1,2}\s+[A-Za-z]{3,9}\s+\d{4})\b"
)
_MONTHS = {
    "jan": 1, "january": 1, "feb": 2, "february": 2, "mar": 3, "march": 3,
    "apr": 4, "april": 4, "may": 5, "jun": 6, "june": 6,
    "jul": 7, "july": 7, "aug": 8, "august": 8, "sep": 9, "sept": 9, "september": 9,
    "oct": 10, "october": 10, "nov": 11, "november": 11, "dec": 12, "december": 12,
}

LLM_SCHEMA: Dict[str, Any] = {
    "type": "object",
    "properties": {
        "results": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {
                    "test_name": {"type": "string"},
                    "value_text": {"type": "string"},
                    "unit": {"type": ["string", "null"]},
                    "reference_range_text": {"type": ["string", "null"]},
                    "source_excerpt": {"type": "string"},
                    "source_page": {"type": "integer"},
                    "confidence": {"type": ["number", "null"]},
                },
                "required": ["test_name", "value_text", "unit", "source_excerpt", "source_page"],
            },
        }
    },
    "required": ["results"],
}
LLM_SYSTEM_PROMPT = (
    "You extract laboratory result rows from the text of a report. Reply with JSON only. "
    "Copy source_excerpt exactly as written in the text. Use only information present in the text. "
    "Never invent a value, unit or range. Never interpret results and never give medical advice."
)


def _is_valid_iso(value: str) -> bool:
    try:
        date.fromisoformat(value)
        return True
    except ValueError:
        return False


def _parse_report_date_token(raw: str) -> Optional[str]:
    """Parse an unambiguous date token into YYYY-MM-DD, or None if invalid or ambiguous."""
    token = raw.strip()
    iso_match = re.fullmatch(r"(\d{4})[-/](\d{2})[-/](\d{2})", token)
    if iso_match:
        candidate = f"{iso_match.group(1)}-{iso_match.group(2)}-{iso_match.group(3)}"
        return candidate if _is_valid_iso(candidate) else None
    slash_match = re.fullmatch(r"(\d{1,2})[-/](\d{1,2})[-/](\d{4})", token)
    if slash_match:
        a, b, y = int(slash_match.group(1)), int(slash_match.group(2)), int(slash_match.group(3))
        if a > 12 and b <= 12:
            d, m = a, b
        elif b > 12 and a <= 12:
            m, d = a, b
        elif a == b and 1 <= a <= 12:
            m, d = a, b
        else:
            return None  # ambiguous DD/MM vs MM/DD
        try:
            return date(y, m, d).isoformat()
        except ValueError:
            return None
    named_mdy = re.fullmatch(r"([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})", token)
    if named_mdy:
        m = _MONTHS.get(named_mdy.group(1).lower())
        if m is None:
            return None
        try:
            return date(int(named_mdy.group(3)), m, int(named_mdy.group(2))).isoformat()
        except ValueError:
            return None
    named_dmy = re.fullmatch(r"(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})", token)
    if named_dmy:
        m = _MONTHS.get(named_dmy.group(2).lower())
        if m is None:
            return None
        try:
            return date(int(named_dmy.group(3)), m, int(named_dmy.group(1))).isoformat()
        except ValueError:
            return None
    return None


def detect_report_date(pages: Sequence[PageText]) -> Optional[str]:
    """Return an ISO date only when the report states it unambiguously, else None.

    A labelled date ("Report date: ...") wins. Otherwise a single distinct date in the first
    lines of page 1 is accepted. Anything ambiguous returns None, which keeps the results out of
    trend charts until a date is known.
    """
    if not pages:
        return None
    first = pages[0].text
    labelled = {parsed for m in _LABELLED_DATE.findall(first) if (parsed := _parse_report_date_token(m))}
    if len(labelled) == 1:
        return next(iter(labelled))
    if len(labelled) > 1:
        return None
    head = "\n".join([line for line in first.splitlines() if line.strip()][:6])
    found = {parsed for m in _ANY_DATE.findall(head) if (parsed := _parse_report_date_token(m))}
    return next(iter(found)) if len(found) == 1 else None


def _strip_trailing_unit(range_text: Optional[str], unit: Optional[str]) -> Optional[str]:
    if not range_text:
        return None
    text = range_text.strip()
    if unit and text.lower().endswith(unit.lower()):
        text = text[: -len(unit)].strip()
    return text or None


def parse_lab_lines(page: PageText) -> List[Dict[str, Any]]:
    """Deterministically parse result lines from one page. Lines that do not look like results are ignored."""
    confidence = OCR_CONFIDENCE if page.source == "ocr" else TEXT_CONFIDENCE
    candidates: List[Dict[str, Any]] = []
    seen = set()
    for raw in page.text.splitlines():
        line = raw.strip()
        if not line or len(line) > MAX_LINE_CHARS or line in seen:
            continue
        numeric = _NUMERIC_LINE.match(line)
        if numeric:
            unit = numeric.group("unit")
            range_text = _strip_trailing_unit(numeric.group("range") or numeric.group("bare_range"), unit)
            # A bare "label number" (for example "page 1") is not a result: require a unit or a range.
            if not unit and not range_text:
                continue
            # "Patient age 45 years" is report metadata, not a lab result.
            name_words = numeric.group("name").strip(" :-").lower().split()
            if name_words[-1:] == ["age"] and (unit or "").lower() in {"years", "year", "yrs", "yr", "months"}:
                continue
            candidates.append({
                "test_name": numeric.group("name").strip(" :-"),
                "value_text": numeric.group("value"),
                "unit": unit,
                "reference_range_text": range_text,
                "source_excerpt": line,
                "source_page": page.page_number,
                "confidence": confidence,
            })
            seen.add(line)
            continue
        qualitative = _QUALITATIVE_LINE.match(line)
        if qualitative:
            candidates.append({
                "test_name": qualitative.group("name").strip(" :-"),
                "value_text": qualitative.group("value"),
                "unit": None,
                "reference_range_text": None,
                "source_excerpt": line,
                "source_page": page.page_number,
                "confidence": confidence,
            })
            seen.add(line)
    return candidates


async def _llm_candidates(pages: Sequence[PageText]) -> Tuple[List[Dict[str, Any]], str, str]:
    body = "\n".join(f"=== PAGE {page.page_number} ===\n{page.text}" for page in pages)[:18000]
    response = await generate_llm_completion(
        workflow_id="lab_extract",
        prompt_version=LLM_PROMPT_VERSION,
        system_prompt=LLM_SYSTEM_PROMPT,
        user_prompt="Extract every lab result row from this report text.\n\n" + body,
        response_schema=LLM_SCHEMA,
        temperature=0.0,
    )
    items = response["output"].get("results", []) if isinstance(response["output"], dict) else []
    candidates: List[Dict[str, Any]] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        reported = item.get("confidence")
        capped = min(float(reported), LLM_CONFIDENCE_CAP) if isinstance(reported, (int, float)) else LLM_CONFIDENCE_CAP
        candidates.append({**item, "confidence": capped})
    return candidates, response["model"], response["prompt_version"]


def to_row(candidate: Dict[str, Any], validated: Dict[str, Any], report_date: Optional[str]) -> Dict[str, Any]:
    """Build the stored row. Original text is kept as written; numbers come only from validation."""
    return {
        "test_name": candidate["test_name"],
        "canonical_test_key": validated["canonical_test_key"],
        "report_date": report_date,
        "value_text": str(candidate["value_text"]),
        "value_number": validated["value_number"],
        "unit": normalize_unit(candidate.get("unit")),
        "range_low": validated["range_low"],
        "range_high": validated["range_high"],
        "range_text": candidate.get("reference_range_text"),
        "source_page": candidate["source_page"],
        "source_excerpt": candidate["source_excerpt"],
        "confidence": validated.get("confidence"),
        "is_uncertain": validated["is_uncertain"],
    }


def _validate_all(
    candidates: Sequence[Dict[str, Any]], pages: Sequence[PageText], report_date: Optional[str]
) -> List[Dict[str, Any]]:
    by_page = {page.page_number: page.text for page in pages}
    rows: List[Dict[str, Any]] = []
    for candidate in candidates:
        page_number = candidate.get("source_page")
        source_text = by_page.get(page_number, "") if isinstance(page_number, int) else ""
        validated = validate_extraction_candidate(candidate, source_text)
        if not isinstance(candidate.get("test_name"), str) or not candidate["test_name"].strip():
            continue  # no name means nothing a reviewer could identify
        rows.append(to_row(candidate, validated, report_date))
    return rows


async def build_lab_rows(
    pages: Sequence[PageText], report_date: Optional[str], *, allow_ai: bool = True
) -> Tuple[List[Dict[str, Any]], str, str, Optional[str]]:
    """Return (rows, model, prompt_version, ai_error_code).

    ai_error_code is set only when the rules found nothing and the AI fallback itself failed.
    allow_ai=False skips the AI fallback (used when the document is confidently not a lab report, so its
    text is not sent to the AI for nothing).
    """
    rule_candidates = [c for page in pages for c in parse_lab_lines(page)]
    if rule_candidates:
        return _validate_all(rule_candidates, pages, report_date), RULES_MODEL, RULES_PROMPT_VERSION, None
    if not allow_ai:
        return [], RULES_MODEL, RULES_PROMPT_VERSION, None
    try:
        candidates, model, prompt_version = await _llm_candidates(pages)
    except AppError:
        return [], RULES_MODEL, RULES_PROMPT_VERSION, "AI_UNAVAILABLE"
    return _validate_all(candidates, pages, report_date), model, prompt_version, None
