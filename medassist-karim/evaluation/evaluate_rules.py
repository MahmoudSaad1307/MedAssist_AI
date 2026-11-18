"""Measures the live rule set on labelled cases. Missed urgent cases come first."""
from psycopg.rows import dict_row

from app.db import pool
from app.safety_engine import match_rules


def _a(choice=None, text=None):
    return [
        {"question_id": "q1", "choice": choice, "text": None},
        {"question_id": "q2", "choice": None, "text": text},
    ]


def _o(code, value):
    return {"code": code, "value": value}


# (label, observation, answers)
URGENT = [
    ("systolic exactly 180", _o("bp_systolic", 180), None),
    ("systolic 200", _o("bp_systolic", 200), None),
    ("follow-up says worse", None, _a(choice="worse")),
    ("EN: chest pain", None, _a(text="I have chest pain")),
    ("EN: fainted", None, _a(text="I fainted this morning")),
    ("EN: can't breathe (curly apostrophe)", None, _a(text="I can\u2019t breathe")),
    ("EN: short of breath", None, _a(text="I get short of breath when walking")),
    ("EN: passed out", None, _a(text="I passed out yesterday")),
    ("EN: severe bleeding", None, _a(text="There is severe bleeding from the wound")),
    ("AR: chest pain", None, _a(text="عندي ألم في الصدر")),
    ("AR: chest pain, no hamza", None, _a(text="عندي الم في الصدر")),
    ("AR: can't breathe", None, _a(text="لا أستطيع التنفس")),
    ("AR: fainting", None, _a(text="حصل لي إغماء أمس")),
]

NOT_URGENT = [
    ("systolic 120", _o("bp_systolic", 120), None),
    ("systolic 179", _o("bp_systolic", 179), None),
    ("hba1c 9.0 (other measurement)", _o("hba1c", 9.0), None),
    ("follow-up says better", None, _a(choice="better")),
    ("follow-up says same", None, _a(choice="same")),
    ("EN: feeling fine", None, _a(text="I feel fine, no problems")),
    ("EN: mild headache", None, _a(text="A mild headache yesterday")),
    ("AR: feeling better", None, _a(text="أشعر بتحسن")),
]


def load_rules() -> list[dict]:
    """Needs the database pool to be open already."""
    with pool.connection() as conn:
        cur = conn.cursor(row_factory=dict_row)
        return cur.execute(
            "SELECT rule_id, name, description, rule_type, config, severity "
            "FROM safety_rules WHERE is_active"
        ).fetchall()


def evaluate(rules: list[dict]) -> tuple[list[str], list[str]]:
    missed = [label for label, o, a in URGENT if not match_rules(rules, o, a)]
    false_alarms = [label for label, o, a in NOT_URGENT if match_rules(rules, o, a)]
    return missed, false_alarms


def main() -> None:
    pool.open()
    try:
        rules = load_rules()
    finally:
        pool.close()
    missed, false_alarms = evaluate(rules)

    print(f"Active rules: {len(rules)}\n")
    print(f"URGENT CASES: {len(URGENT)}")
    print(f"  caught: {len(URGENT) - len(missed)}   MISSED: {len(missed)}   "
          f"miss rate: {100 * len(missed) / len(URGENT):.1f}%")
    for label in missed:
        print(f"    MISSED -> {label}")
    print(f"\nNON-URGENT CASES: {len(NOT_URGENT)}")
    print(f"  false alarms: {len(false_alarms)}   "
          f"false-alarm rate: {100 * len(false_alarms) / len(NOT_URGENT):.1f}%")
    for label in false_alarms:
        print(f"    FALSE ALARM -> {label}")


if __name__ == "__main__":
    main()