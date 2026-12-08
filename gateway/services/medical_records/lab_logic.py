"""Pure, synthetic-data-only business rules for Files & Lab Results (Marwan).

Moved from n8n/logic/lab_logic.py so the gateway can call it directly (no n8n, no HTTP hop).
Behaviour is unchanged except for the two additions marked "ADDED" below. No I/O, no database,
no network: every function is deterministic and safe to unit test.
"""
from datetime import date
import math
import re

LOW_CONFIDENCE_THRESHOLD = 0.8
ALLOWED_CATEGORIES = {"laboratory", "imaging", "medication", "clinical_history"}
ALLOWED_FILE_SUFFIXES = {".pdf", ".png", ".jpg", ".jpeg"}

# ADDED: the gateway/database spell the category with a hyphen, the UI model with an underscore.
_CATEGORY_ALIASES = {"clinical-history": "clinical_history"}

# ADDED: server-side upload allow-list (the gateway previously checked only size and emptiness).
ALLOWED_MIME_BY_SUFFIX = {
    ".pdf": {"application/pdf"},
    ".png": {"image/png"},
    ".jpg": {"image/jpeg"},
    ".jpeg": {"image/jpeg"},
}
_MAGIC_BYTES = {
    ".pdf": (b"%PDF-",),
    ".png": (b"\x89PNG\r\n\x1a\n",),
    ".jpg": (b"\xff\xd8\xff",),
    ".jpeg": (b"\xff\xd8\xff",),
}


def error_response(code: str, message: str, details=None) -> dict:
    result = {"error": message, "code": code}
    if details is not None:
        result["details"] = list(details)
    return result


def normalize_category(category):
    """Return the UI spelling of a category (hyphen -> underscore), or None if it is not allowed."""
    if not isinstance(category, str):
        return None
    value = _CATEGORY_ALIASES.get(category.strip().lower(), category.strip().lower())
    return value if value in ALLOWED_CATEGORIES else None


def validate_required(payload: dict, required: tuple[str, ...]) -> list[str]:
    if not isinstance(payload, dict):
        return list(required)
    return [key for key in required if key not in payload or payload[key] is None or payload[key] == ""]


def validate_document_input(payload: dict) -> list[str]:
    missing = validate_required(payload, ("file_url", "original_filename", "patient_id", "uploaded_by"))
    if payload.get("category") is not None and normalize_category(payload.get("category")) is None:
        missing.append("category")
    return missing


def _suffix(filename) -> str:
    if not isinstance(filename, str) or "." not in filename:
        return ""
    return "." + filename.rsplit(".", 1)[-1].lower()


def allowed_file(filename: str) -> bool:
    return _suffix(filename) in ALLOWED_FILE_SUFFIXES


def validate_upload(filename, content_type, data: bytes) -> str | None:
    """ADDED: return None when the upload is acceptable, else a safe reason code.

    Checks the extension, the declared MIME type and the file's leading bytes, so a renamed or
    mislabelled file is rejected. The reason never includes file content or the file name.
    """
    suffix = _suffix(filename)
    if suffix not in ALLOWED_FILE_SUFFIXES:
        return "UNSUPPORTED_FILE_TYPE"
    declared = (content_type or "").split(";")[0].strip().lower()
    if declared not in ALLOWED_MIME_BY_SUFFIX[suffix]:
        return "UNSUPPORTED_FILE_TYPE"
    if not isinstance(data, (bytes, bytearray)) or not data:
        return "EMPTY_FILE"
    if not any(bytes(data[: len(magic)]) == magic for magic in _MAGIC_BYTES[suffix]):
        return "UNSUPPORTED_FILE_TYPE"
    return None


def parse_number(value):
    if isinstance(value, bool) or value is None:
        return None
    if isinstance(value, (int, float)):
        number = float(value)
        return number if math.isfinite(number) else None
    raw = str(value).strip()
    # "7,500" could be seven thousand five hundred or 7.5: never guess. A doctor must enter the number.
    if re.fullmatch(r"[1-9]\d{0,2},\d{3}", raw):
        return None
    text = raw.replace(",", ".")
    if not re.fullmatch(r"(?:\d+\.?\d*|\.\d+)", text):
        return None
    number = float(text)
    return number if math.isfinite(number) else None


def parse_reference_range(text):
    """Conservatively parse numeric two-sided and one-sided ranges; never infer missing bounds."""
    if not isinstance(text, str) or not text.strip():
        return {"low": None, "high": None, "text": text if isinstance(text, str) else None}
    raw = text.strip()
    one_sided = re.fullmatch(r"\s*(?:<|<=|≤)\s*(\d+(?:\.\d+)?)\s*", raw)
    if one_sided:
        return {"low": None, "high": float(one_sided.group(1)), "text": raw}
    one_sided = re.fullmatch(r"\s*(?:>|>=|≥)\s*(\d+(?:\.\d+)?)\s*", raw)
    if one_sided:
        return {"low": float(one_sided.group(1)), "high": None, "text": raw}
    pair = re.fullmatch(r"\s*(\d+(?:\.\d+)?)\s*(?:-|–|to)\s*(\d+(?:\.\d+)?)\s*", raw, re.I)
    if pair:
        low, high = float(pair.group(1)), float(pair.group(2))
        if low <= high:
            return {"low": low, "high": high, "text": raw}
    return {"low": None, "high": None, "text": raw}


def canonical_test_key(name: str) -> str | None:
    if not isinstance(name, str) or not name.strip():
        return None
    normalized = re.sub(r"[^a-z0-9]+", "_", name.strip().lower()).strip("_")
    aliases = {
        "thyroid_stimulating_hormone": "tsh",
        "thyrotropin": "tsh",
    }
    return aliases.get(normalized, normalized) or None


def get_range_status(value, low, high) -> str:
    if parse_number(value) is None or (low is None and high is None):
        return "unknown"
    if low is not None and high is not None and low > high:
        return "unknown"
    number = float(value)
    if low is not None and number < low:
        return "below_range"
    if high is not None and number > high:
        return "above_range"
    return "within_range"


def normalize_unit(unit: str | None) -> str | None:
    """Normalize presentation-only spacing/known spellings; never convert quantities."""
    if not isinstance(unit, str) or not unit.strip():
        return None
    compact = re.sub(r"\s+", "", unit.strip()).replace("μ", "µ")
    aliases = {"mg/dl": "mg/dL", "g/dl": "g/dL", "mmol/l": "mmol/L", "miu/l": "mIU/L", "10^9/l": "10^9/L", "x10^9/l": "10^9/L"}
    return aliases.get(compact.lower(), compact)


def is_plausible_value(value, unit: str | None) -> bool:
    number = parse_number(value)
    normalized = normalize_unit(unit)
    if number is None or normalized is None or number < 0 or number > 1_000_000_000:
        return False
    if normalized.lower() in {"%", "percent", "percentage"} and number > 100:
        return False
    return True


def requires_acknowledgement(extraction: dict) -> bool:
    return (
        bool(extraction.get("is_uncertain"))
        or extraction.get("extracted", {}).get("value_number") is None
        or extraction.get("confidence") is None
        or extraction.get("confidence", 0) < LOW_CONFIDENCE_THRESHOLD
    )


def is_eligible(extraction: dict) -> bool:
    review = extraction.get("review", {})
    verified = review.get("verified")
    return (
        review.get("status") == "verified"
        and review.get("reviewed_by") is not None
        and review.get("reviewed_at") is not None
        and (not requires_acknowledgement(extraction) or review.get("acknowledged_uncertain") is True)
        and isinstance(verified, dict)
        and parse_number(verified.get("value_number")) is not None
        and bool((verified.get("unit") or "").strip())
        and bool(extraction.get("canonical_test_key"))
    )


def apply_review(extraction: dict, request: dict, reviewer_id: str, reviewed_at: str) -> dict:
    """Return a copy; original extracted evidence is never changed."""
    if request.get("expected_version") != extraction.get("version"):
        raise ValueError("VERSION_CONFLICT")
    decision = request.get("decision")
    current = extraction.get("review", {})
    updated = {
        **extraction,
        "extracted": dict(extraction["extracted"]),
        "reference_range": dict(extraction["reference_range"]),
        "review": dict(current),
    }
    if decision == "verify":
        if current.get("status") in {"verified", "flagged"}:
            raise ValueError("ALREADY_REVIEWED")
        if requires_acknowledgement(extraction) and request.get("acknowledge_uncertain") is not True:
            raise ValueError("INVALID_INPUT")
        pending_edit = current.get("verified") if current.get("status") == "corrected" else None
        if isinstance(pending_edit, dict):
            value, unit = pending_edit.get("value_number"), pending_edit.get("unit")
            low, high = pending_edit.get("low"), pending_edit.get("high")
        else:
            value = extraction["extracted"].get("value_number")
            unit = extraction["extracted"].get("unit")
            low, high = extraction["reference_range"].get("low"), extraction["reference_range"].get("high")
        if value is None or not unit:
            raise ValueError("INVALID_INPUT")
        updated["review"] = {
            "status": "verified",
            "verified": {"value_number": value, "unit": unit, "low": low, "high": high},
            "flag_reason": None,
            "acknowledged_uncertain": bool(request.get("acknowledge_uncertain")),
            "reviewed_by": reviewer_id,
            "reviewed_at": reviewed_at,
        }
    elif decision == "correct":
        edit = request.get("edit")
        if not isinstance(edit, dict) or parse_number(edit.get("value_number")) is None or not (edit.get("unit") or "").strip():
            raise ValueError("INVALID_INPUT")
        low, high = edit.get("low"), edit.get("high")
        if low is not None and high is not None and low > high:
            raise ValueError("INVALID_INPUT")
        if not is_plausible_value(edit.get("value_number"), edit.get("unit")):
            raise ValueError("INVALID_INPUT")  # ADDED: a typo such as 1e12 or a negative value is refused
        updated["review"] = {
            "status": "corrected",
            "verified": dict(edit),
            "flag_reason": None,
            "acknowledged_uncertain": False,
            "reviewed_by": None,
            "reviewed_at": None,
        }
    elif decision == "flag":
        if not (request.get("flag_reason") or "").strip():
            raise ValueError("INVALID_INPUT")
        updated["review"] = {
            "status": "flagged",
            "verified": None,
            "flag_reason": request["flag_reason"],
            "acknowledged_uncertain": False,
            "reviewed_by": reviewer_id,
            "reviewed_at": reviewed_at,
        }
    else:
        raise ValueError("INVALID_INPUT")
    updated["version"] = extraction["version"] + 1
    return updated


def select_validated_observations(extractions: list[dict]) -> list[dict]:
    observations = []
    for item in extractions:
        if not is_eligible(item) or not item.get("report_date"):
            continue
        try:
            date.fromisoformat(item["report_date"])
        except (TypeError, ValueError):
            continue
        verified = item["review"]["verified"]
        observations.append({
            "observation_id": "obs_" + item["result_id"],
            "patient_id": item["patient_id"],
            "document_id": item["document_id"],
            "result_id": item["result_id"],
            "canonical_test_key": item["canonical_test_key"],
            "test_name": item["test_name"],
            "value_number": float(verified["value_number"]),
            "unit": verified["unit"].strip(),
            "low": verified.get("low"),
            "high": verified.get("high"),
            "observed_on": item["report_date"],
            "range_status": get_range_status(verified["value_number"], verified.get("low"), verified.get("high")),
        })
    return observations


def can_chart_as_one_series(observations: list[dict]) -> bool:
    if not observations:
        return False
    first = observations[0]
    unit = (first.get("unit") or "").strip().lower()
    return bool(unit) and all(
        item.get("patient_id") == first.get("patient_id")
        and item.get("canonical_test_key") == first.get("canonical_test_key")
        and (item.get("unit") or "").strip().lower() == unit
        for item in observations
    )


def validate_extraction_candidate(candidate: dict, source_text: str) -> dict:
    """Invalid candidate is retained but explicitly uncertain; no silent correction/drop."""
    required = ("test_name", "value_text", "unit", "source_excerpt", "source_page", "confidence")
    invalid = any(key not in candidate for key in required)
    excerpt = candidate.get("source_excerpt")
    if not isinstance(excerpt, str) or not excerpt or excerpt not in source_text:
        invalid = True
    test_name = candidate.get("test_name")
    if not isinstance(test_name, str) or not test_name.strip() or test_name.casefold() not in source_text.casefold():
        invalid = True
    if not isinstance(candidate.get("source_page"), int) or candidate.get("source_page", 0) < 1:
        invalid = True
    value = parse_number(candidate.get("value_text"))
    supplied_number = candidate.get("value_number")
    if supplied_number is not None and parse_number(supplied_number) is None:
        invalid = True
    if supplied_number is not None and value is not None and float(supplied_number) != value:
        invalid = True
    if value is not None and not is_plausible_value(value, candidate.get("unit")):
        invalid = True
    confidence = candidate.get("confidence")
    if confidence is not None and (not isinstance(confidence, (int, float)) or not 0 <= confidence <= 1):
        invalid = True
    result = dict(candidate)
    parsed_range = parse_reference_range(candidate.get("reference_range_text"))
    result["canonical_test_key"] = canonical_test_key(candidate.get("test_name", ""))
    result["range_low"] = parsed_range["low"]
    result["range_high"] = parsed_range["high"]
    result["value_number"] = value if not invalid else None
    result["is_uncertain"] = (
        bool(candidate.get("is_uncertain"))
        or invalid
        or value is None
        or confidence is None
        or confidence < LOW_CONFIDENCE_THRESHOLD
    )
    return result


def build_trend_text_alternative(observations: list[dict]) -> str:
    """Create a plain-text, non-color-dependent summary of an already validated series."""
    if not observations:
        return "No validated observations are available."
    if not can_chart_as_one_series(observations):
        return "Trend cannot be displayed because observations do not share one patient, test and unit."
    ordered = sorted(observations, key=lambda row: row["observed_on"])
    first = ordered[0]
    parts = [f"{first['test_name']} trend, unit {first['unit']}, {len(ordered)} validated observations."]
    for row in ordered:
        parts.append(f"{row['observed_on']}: {row['value_number']} {row['unit']} ({row['range_status']}).")
    return " ".join(parts)


def is_patient_visible(explanation: dict) -> bool:
    return explanation.get("review_status") == "approved"


def build_knowledge_query(test_name: str) -> str:
    """The retrieval query is the test name only; caller must not append patient/value data."""
    if not isinstance(test_name, str) or not test_name.strip():
        raise ValueError("INVALID_INPUT")
    return test_name.strip()


def validate_sources(answerable: bool, passages: list[dict]) -> bool:
    return answerable is True and bool(passages)
