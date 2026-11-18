import pytest

from app.safety_engine import match_rules

# Same rules as the starter set in 03_seed_demo.sql
RULES = [
    {"rule_type": "threshold", "severity": "critical",
     "config": {"code": "bp_systolic", "op": ">=", "value": 180}},
    {"rule_type": "trend", "severity": "medium",
     "config": {"question_id": "q1", "choice": "worse"}},
    {"rule_type": "keyword", "severity": "high",
     "config": {"language": "en", "keywords": ["chest pain", "can't breathe", "fainted"]}},
]


def obs(code, value):
    return {"code": code, "value": value}


def answers(choice=None, text=None):
    return [
        {"question_id": "q1", "choice": choice, "text": None},
        {"question_id": "q2", "choice": None, "text": text},
    ]


# (label, observation, answers): every one of these MUST raise an alert
URGENT = [
    ("systolic exactly 180", obs("bp_systolic", 180), None),
    ("systolic 195", obs("bp_systolic", 195), None),
    ("follow-up says worse", None, answers(choice="worse")),
    ("chest pain in text", None, answers(text="I have chest pain")),
    ("fainted, upper case", None, answers(text="I FAINTED this morning")),
    ("curly apostrophe", None, answers(text="I can\u2019t breathe")),
    ("double space", None, answers(text="I can't  breathe at night")),
]

# These must NOT raise an alert
NOT_URGENT = [
    ("systolic 179", obs("bp_systolic", 179), None),
    ("systolic 128", obs("bp_systolic", 128), None),
    ("different measurement", obs("hba1c", 9.0), None),
    ("follow-up says better", None, answers(choice="better")),
    ("follow-up says same", None, answers(choice="same")),
    ("harmless text", None, answers(text="I feel fine, no problems")),
    ("no text at all", None, answers()),
]


@pytest.mark.parametrize("label, observation, ans", URGENT)
def test_urgent_cases_are_never_missed(label, observation, ans):
    assert match_rules(RULES, observation, ans), f"MISSED urgent case: {label}"


@pytest.mark.parametrize("label, observation, ans", NOT_URGENT)
def test_non_urgent_cases_do_not_fire(label, observation, ans):
    assert match_rules(RULES, observation, ans) == [], f"False alarm: {label}"


def test_broken_rule_does_not_crash():
    broken = [{"rule_type": "threshold", "severity": "high", "config": {"code": "x"}}]
    assert match_rules(broken, obs("x", 5), None) == []