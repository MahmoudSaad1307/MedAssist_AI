import pytest

from app.safety_engine import match_rules

RULES = [{
    "rule_type": "keyword",
    "severity": "high",
    "config": {"language": "ar", "keywords": ["ألم في الصدر", "لا أستطيع التنفس", "إغماء", "أغمي علي"]},
}]


def answers(text):
    return [{"question_id": "q2", "choice": None, "text": text}]


@pytest.mark.parametrize("text", [
    "عندي ألم في الصدر",
    "عندي الم في الصدر",          # hamza left out
    "ألَم في الصدر",              # with a diacritic
    "لا استطيع التنفس",           # hamza left out
    "حصل لي إغماء أمس",
    "اغمي علي الصباح",
])
def test_arabic_urgent_text_is_caught(text):
    assert match_rules(RULES, None, answers(text)), f"MISSED: {text}"


@pytest.mark.parametrize("text", ["أشعر بتحسن", "الحمد لله أنا بخير"])
def test_arabic_harmless_text_does_not_fire(text):
    assert match_rules(RULES, None, answers(text)) == []