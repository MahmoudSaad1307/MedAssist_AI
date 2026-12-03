"""Unit tests: no database, no network."""
from __future__ import annotations

from datetime import datetime

import pytest

from app.errors import ApiError
from app.providers import llm, tts
from app.services import ingestion, knowledge
from app.timeutil import TZ, iso, parse_date
from app import validation
from tests import fakes


def test_iso_has_offset_and_seconds():
    dt = datetime(2026, 11, 10, 9, 30, 12, 999, tzinfo=TZ)
    assert iso(dt) == "2026-11-10T09:30:12+02:00"
    assert iso(None) is None


@pytest.mark.parametrize("value", ["2026-13-01", "10-11-2026", "", None, "2026-02-30"])
def test_parse_date_rejects_bad_values(value):
    with pytest.raises(ApiError) as e:
        parse_date(value, "date_from")
    assert e.value.status == 400 and e.value.code == "INVALID_INPUT"


def test_relevance_labels_follow_contract_cutoffs():
    assert knowledge.relevance_label(0.80) == "high"
    assert knowledge.relevance_label(0.75) == "high"
    assert knowledge.relevance_label(0.60) == "medium"
    assert knowledge.relevance_label(0.20) == "low"


def test_language_validation_codes():
    with pytest.raises(ApiError) as e:
        validation.check_language("fr")
    assert e.value.code == "UNSUPPORTED_LANGUAGE"
    validation.check_language(None, allow_none=True)


def test_chunking_keeps_text_and_respects_size():
    text = ("Sentence number one is here. " * 120).strip()
    chunks = ingestion.chunk_text(text, size=400, overlap=50)
    assert len(chunks) > 3
    assert all(len(c) <= 400 for c in chunks)


def test_txt_extraction_handles_arabic_utf8():
    data = "مرحبا بالعالم".encode("utf-8")
    pages = ingestion.extract_pages(data, ".txt")
    assert pages == [(None, "مرحبا بالعالم")]


def test_unsupported_extension():
    with pytest.raises(ingestion.ExtractionError):
        ingestion.extract_pages(b"abc", ".exe")


def test_tts_split_text_never_exceeds_200_chars():
    text = "This is a fairly long sentence that keeps going. " * 30 + "x" * 450
    pieces = tts.split_text(text)
    assert pieces and all(len(p) <= 200 for p in pieces)
    assert "".join(pieces).replace(" ", "") == text.replace(" ", "")


def test_wav_join_sums_durations():
    audio, duration = tts._join_wavs([fakes.make_wav(0.5), fakes.make_wav(0.25)])
    assert audio[:4] == b"RIFF"
    assert abs(duration - 0.75) < 0.01


def test_wav_parser_tolerates_streaming_header():
    wav = bytearray(fakes.make_wav(0.1))
    data_pos = wav.find(b"data")
    wav[data_pos + 4:data_pos + 8] = b"\xff\xff\xff\xff"  # unknown length, as streamed
    fmt, pcm = tts._wav_parts(bytes(wav))
    assert fmt == (1, 2, 24000) and len(pcm) > 0


def test_strict_schema_detection():
    strict = {"type": "object", "additionalProperties": False, "properties": {"a": {"type": "string"}},
              "required": ["a"]}
    loose = {"type": "object", "properties": {"a": {"type": "string"}}, "required": []}
    assert llm._strict_compatible(strict)
    assert not llm._strict_compatible(loose)


def test_extract_json_tolerates_code_fences():
    assert llm._extract_json('```json\n{"a": 1}\n```') == {"a": 1}
    assert llm._extract_json('Sure! {"a": 2} done') == {"a": 2}
