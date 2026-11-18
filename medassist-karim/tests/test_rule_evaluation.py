from evaluation.evaluate_rules import evaluate, load_rules


def test_no_urgent_case_is_missed(client):
    missed, _ = evaluate(load_rules())
    assert missed == [], f"Missed urgent cases: {missed}"


def test_no_false_alarms_on_known_cases(client):
    _, false_alarms = evaluate(load_rules())
    assert false_alarms == [], f"False alarms: {false_alarms}"