"""Regression tests for two unflagged errors found by scripts/accuracy_pipeline.py (synthetic data)."""
from services.medical_records.extraction import parse_lab_lines
from services.medical_records.lab_logic import parse_number, validate_extraction_candidate
from services.medical_records.text_extraction import PageText


def _parse(line):
    return parse_lab_lines(PageText(1, line, "pdf_text"))


def test_ambiguous_comma_is_never_guessed():
    assert parse_number("7,500") is None
    assert parse_number("4,1") == 4.1
    assert parse_number("0,125") == 0.125


def test_ambiguous_comma_row_is_kept_and_marked_uncertain():
    line = "White cell count 7,500 /uL; reference 4000 - 11000"
    [candidate] = _parse(line)
    result = validate_extraction_candidate(candidate, line)
    assert result["value_text"] == "7,500"
    assert result["value_number"] is None
    assert result["is_uncertain"] is True


def test_patient_age_is_not_a_lab_result():
    assert _parse("Patient age 45 years") == []
    assert _parse("Age: 45 years") == []
    assert len(_parse("Hemoglobin 13.8 g/dL; reference 12.0 - 16.0")) == 1
