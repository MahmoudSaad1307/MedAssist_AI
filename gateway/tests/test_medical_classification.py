"""Stage B1: automatic document classification (rules first, AI only as a fallback, never forced)."""
import asyncio
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

os.environ["MEDASSIST_STORAGE_MODE"] = "memory"
os.environ["MEDASSIST_AI_MODE"] = "local"

from core.errors import AppError  # noqa: E402
from services.medical_records import classification  # noqa: E402
from services.medical_records.classification import (  # noqa: E402
    AI_CONFIDENCE_CAP,
    CATEGORIES,
    MAX_AI_CHARS,
    classify_document,
    score_categories,
)
from services.medical_records.text_extraction import PageText  # noqa: E402

LAB_TEXT = "\n".join([
    "Complete Blood Count",
    "Synthetic patient record | Patient DEMO-001 | 2026-11-06",
    "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
    "White blood cells 7.4 10^9/L; reference 4.0 - 11.0",
    "TSH 2.1 mIU/L; reference <4.2",
    "Urine nitrite Negative",
])
IMAGING_TEXT = "Chest X-ray report\nFindings: no acute cardiopulmonary abnormality.\nImpression: normal study."
MEDICATION_TEXT = (
    "Prescription\nMetformin 500 mg tablet, take 1 tablet twice daily\nAtorvastatin 20 mg once daily"
)
HISTORY_TEXT = (
    "Chief complaint: cough for 3 days.\nPast medical history: asthma.\n"
    "Assessment: mild bronchitis.\nPlan: rest and fluids."
)
# Evidence for two categories at once: clinical history leads the labs by less than the required margin.
MIXED_TEXT = "\n".join([
    "Chief complaint: fatigue.",
    "Past medical history: none.",
    "Hemoglobin 13.8 g/dL; reference 12.0 - 16.0",
    "Glucose 95 mg/dL; reference 70 - 99",
])
VAGUE_TEXT = "Scan of the chest taken yesterday, see attached."


def pages(*texts, source="pdf_text"):
    return [PageText(index, text, source) for index, text in enumerate(texts, start=1)]


def run(coro):
    return asyncio.run(coro)


@pytest.fixture(autouse=True)
def local_ai(monkeypatch):
    monkeypatch.setenv("MEDASSIST_AI_MODE", "local")
    monkeypatch.delenv("MEDASSIST_AI_FORCE_ERROR", raising=False)


def fake_ai(monkeypatch, output, calls=None):
    async def fake(**kwargs):
        if calls is not None:
            calls.append(kwargs)
        return {"output": output, "model": "test-model", "prompt_version": "doc_classify_v1", "latency_ms": 1}

    monkeypatch.setattr(classification, "generate_llm_completion", fake)


# ------------------------------------------------------------ rules decide clear documents

@pytest.mark.parametrize(
    "text, expected",
    [
        (LAB_TEXT, "laboratory"),
        (IMAGING_TEXT, "imaging"),
        (MEDICATION_TEXT, "medication"),
        (HISTORY_TEXT, "clinical-history"),
        ("تقرير تحليل دم\nالمعدل الطبيعي", "laboratory"),
        ("تقرير أشعة مقطعية على الصدر", "imaging"),
    ],
)
def test_clear_documents_are_classified_by_rules_without_the_ai(monkeypatch, text, expected):
    def must_not_be_called(**kwargs):
        raise AssertionError("the AI must not be called when the rules are clear")

    monkeypatch.setattr(classification, "generate_llm_completion", must_not_be_called)
    result = run(classify_document(pages(text)))
    assert result.category == expected
    assert result.source == "rule" and result.uncertain is False
    assert result.ai_attempted is False
    assert 0.7 <= result.confidence <= 0.95


def test_a_short_clear_title_is_enough():
    result = run(classify_document(pages("Chest X-ray report, no lab values on this page.")))
    assert result.category == "imaging" and result.source == "rule"


def test_scores_cover_all_four_categories_and_report_no_text():
    scores = score_categories(pages(LAB_TEXT))
    assert set(scores) == set(CATEGORIES)
    assert scores["laboratory"] > 0 and scores["imaging"] == 0
    result = run(classify_document(pages(LAB_TEXT)))
    assert "Hemoglobin 13.8" not in repr(result)


def test_result_rows_with_a_range_count_as_lab_evidence_but_drug_lines_do_not():
    lab_rows_only = pages("Hemoglobin 13.8 g/dL; reference 12.0 - 16.0\nGlucose 95 mg/dL; reference 70 - 99")
    assert score_categories(lab_rows_only)["laboratory"] >= 6 + 4  # two rows (6) + two keywords (4)
    drug_line = pages("Metformin 500 mg; take with food")
    scores = score_categories(drug_line)
    assert scores["laboratory"] == 0  # the range text has no digit
    assert scores["medication"] == 1  # one dose mention


def test_a_lab_unit_is_not_mistaken_for_a_drug_dose():
    assert score_categories(pages("Glucose 95 mg/dL"))["medication"] == 0


# ------------------------------------------------------------ the decision rule

def test_decision_needs_enough_evidence_and_a_clear_lead():
    decide = classification._decide
    base = {category: 0 for category in CATEGORIES}
    assert decide({**base, "laboratory": 3}) == ("laboratory", 0.7)
    assert decide({**base, "laboratory": 2}) is None  # too little evidence
    assert decide({**base, "laboratory": 5, "imaging": 3}) is None  # lead of 2 is not enough
    assert decide({**base, "laboratory": 4, "imaging": 4}) is None  # tie
    assert decide({**base, "laboratory": 30})[1] == 0.95  # confidence is capped


# ------------------------------------------------------------ ambiguous: AI fallback, never forced

def test_mixed_document_is_ambiguous_and_the_ai_failing_leaves_no_suggestion(monkeypatch):
    async def down(**kwargs):
        raise AppError(503, "AI_UNAVAILABLE", "down")

    monkeypatch.setattr(classification, "generate_llm_completion", down)
    scores = score_categories(pages(MIXED_TEXT))
    assert scores["laboratory"] - scores["clinical-history"] < classification.MIN_MARGIN
    result = run(classify_document(pages(MIXED_TEXT)))
    assert result.category is None and result.source == "none"
    assert result.uncertain is True and result.confidence == 0.0
    assert result.ai_attempted is True


def test_ai_suggestion_is_accepted_but_always_uncertain_and_capped(monkeypatch):
    fake_ai(monkeypatch, {"category": "imaging", "confidence": 0.99})
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category == "imaging" and result.source == "ai"
    assert result.uncertain is True
    assert result.confidence == AI_CONFIDENCE_CAP
    assert result.model == "test-model" and result.prompt_version == "doc_classify_v1"
    assert result.ai_attempted is True


def test_ai_without_a_confidence_gets_the_capped_value(monkeypatch):
    fake_ai(monkeypatch, {"category": "medication"})
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category == "medication" and result.confidence == AI_CONFIDENCE_CAP


@pytest.mark.parametrize("answer", ["unknown", "radiology", "", None, 5])
def test_unknown_or_invented_ai_categories_are_not_used(monkeypatch, answer):
    fake_ai(monkeypatch, {"category": answer, "confidence": 0.9})
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category is None and result.source == "none" and result.uncertain is True


def test_ai_answer_that_is_not_an_object_is_not_used(monkeypatch):
    fake_ai(monkeypatch, "imaging")
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category is None


def test_only_a_small_piece_of_the_first_page_is_sent_to_the_ai(monkeypatch):
    calls = []
    fake_ai(monkeypatch, {"category": "imaging", "confidence": 0.5}, calls)
    long_first_page = VAGUE_TEXT + " " + ("filler " * 1000)
    run(classify_document(pages(long_first_page, "SECRET-PAGE-2 Hemoglobin")))
    assert len(calls) == 1
    call = calls[0]
    assert "SECRET-PAGE-2" not in call["user_prompt"]
    assert len(call["user_prompt"]) <= MAX_AI_CHARS + 100
    assert call["temperature"] == 0.0
    assert call["workflow_id"] == "document_classify"
    assert call["response_schema"]["properties"]["category"]["enum"] == [*CATEGORIES, "unknown"]


def test_empty_or_tiny_text_never_calls_the_ai(monkeypatch):
    def must_not_be_called(**kwargs):
        raise AssertionError("no text, no AI call")

    monkeypatch.setattr(classification, "generate_llm_completion", must_not_be_called)
    for text in ("", "   \n  ", "hello"):
        result = run(classify_document(pages(text)))
        assert result.category is None and result.source == "none" and result.ai_attempted is False
    assert run(classify_document([])).category is None


# ------------------------------------------------------------ the real AI client in test mode

def test_the_local_test_ai_gives_no_suggestion_instead_of_a_wrong_one():
    # In MEDASSIST_AI_MODE=local the client returns placeholder text, which fails the schema: no suggestion.
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category is None and result.source == "none" and result.ai_attempted is True


def test_a_forced_ai_outage_is_handled(monkeypatch):
    monkeypatch.setenv("MEDASSIST_AI_FORCE_ERROR", "503")
    result = run(classify_document(pages(VAGUE_TEXT)))
    assert result.category is None and result.uncertain is True and result.ai_attempted is True
