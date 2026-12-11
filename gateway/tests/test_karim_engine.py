"""Karim's safety rules: pure logic, no database. Urgent cases must never be missed."""
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))

from core.safety_engine import match_rules  # noqa: E402

RULES = [
    {"rule_type": "threshold", "priority": "urgent", "config": {"code": "bp_systolic", "op": ">=", "value": 180}},
    {"rule_type": "flag", "priority": "urgent", "config": {"flag": "critical"}},
    {"rule_type": "trend", "priority": "elevated", "config": {"question_id": "q1", "choice": "worse"}},
    {"rule_type": "keyword", "priority": "urgent", "config": {
        "keywords": ["chest pain", "can't breathe", "fainted", "ألم في الصدر", "لا أستطيع التنفس", "إغماء"]}},
]


def obs(code, value, flag="normal"):
    return {"code": code, "value": value, "flag": flag}


def ans(choice=None, text=None):
    return [{"question_id": "q1", "choice": choice, "text": None}, {"question_id": "q2", "choice": None, "text": text}]


URGENT = [
    ("systolic exactly 180", obs("bp_systolic", 180), None),
    ("critical lab flag", obs("potassium", 7.5, "critical"), None),
    ("follow-up says worse", None, ans(choice="worse")),
    ("EN chest pain", None, ans(text="I have chest pain")),
    ("EN fainted upper case", None, ans(text="I FAINTED this morning")),
    ("EN curly apostrophe", None, ans(text="I can\u2019t breathe")),
    ("AR chest pain", None, ans(text="عندي ألم في الصدر")),
    ("AR chest pain without hamza", None, ans(text="عندي الم في الصدر")),
    ("AR can't breathe without hamza", None, ans(text="لا استطيع التنفس")),
    ("AR fainting", None, ans(text="حصل لي إغماء أمس")),
]
NOT_URGENT = [
    ("systolic 179", obs("bp_systolic", 179), None),
    ("other measurement", obs("hba1c", 9.0, "high"), None),
    ("follow-up better", None, ans(choice="better")),
    ("follow-up same", None, ans(choice="same")),
    ("harmless EN text", None, ans(text="I feel fine, no problems")),
    ("harmless AR text", None, ans(text="أشعر بتحسن")),
]


@pytest.mark.parametrize("label, o, a", URGENT)
def test_urgent_never_missed(label, o, a):
    assert match_rules(RULES, o, a), f"MISSED urgent case: {label}"


@pytest.mark.parametrize("label, o, a", NOT_URGENT)
def test_no_false_alarm(label, o, a):
    assert match_rules(RULES, o, a) == [], f"False alarm: {label}"


def test_broken_rule_does_not_crash():
    assert match_rules([{"rule_type": "threshold", "priority": "urgent", "config": {"code": "x"}}], obs("x", 5), None) == []
