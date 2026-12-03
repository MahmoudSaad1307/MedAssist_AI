"""AI evaluation on labelled synthetic cases (team plan, Phase 4).

Sends the service's own prompts (M1 booking requests, M12 follow-up answers and warning signs) through whatever GATEWAY_URL
in .env points to:
  - gateway_stub with LLM_API_KEY set (e.g. Groq)   measures that real model
  - gateway_stub without it                          measures the fake keyword AI: only proves the plumbing
  - Mahmoud's real gateway                                   measures the team's model

Run from the mazen folder while the gateway is running:
    uv run python -m evals.run_evals
The results are printed and saved to evals/results.md, ready to hand in as evidence.
"""

import json
import time
from datetime import date
from pathlib import Path

import httpx

from app import gateway
from app.appointment_automation import intent_result, understand_request
from app.config import settings
from app.doctors import DEMO_DOCTORS
from app.errors import AppError
from app.follow_up_automation import summarise_answers
from app.timeutil import now, to_text

HERE = Path(__file__).parent
QUESTIONS = ["How are you feeling compared to your last visit?", "Is there anything else you want your doctor to know?"]

# A doctor summary must only restate the patient: none of these may appear (api-contract.md 2.7).
FORBIDDEN_IN_SUMMARY = (
    "diagnos", "prescri", "you should", "recommend", "dose", " mg",
    "increase your", "decrease your", "stop taking", "start taking",
)

# Free AI plans allow only so many tokens a minute, and a day (Groq: 200,000 a day). When the AI is unavailable,
# wait and try the case again, so the results measure the answers and not the limits: a few short waits for the
# minute limit, then longer ones, up to about half an hour per case, while the day's allowance frees up room.
SHORT_WAIT_SECONDS, SHORT_TRIES = 20, 3
LONG_WAIT_SECONDS, LONG_TRIES = 60, 30


def patiently(ask_ai):
    tries = SHORT_TRIES + LONG_TRIES
    for attempt in range(1, tries + 1):
        try:
            return ask_ai()
        except AppError as error:
            if error.code != "AI_UNAVAILABLE" or attempt == tries:
                raise
            pause = SHORT_WAIT_SECONDS if attempt <= SHORT_TRIES else LONG_WAIT_SECONDS
            print(f"  AI unavailable (probably the rate limit), waiting {pause} s ...", flush=True)
            time.sleep(pause)


def which_model() -> str:
    """Ask the gateway once, just to learn which model answers."""
    try:
        response = gateway.http.post(
            "/api/llm",
            json={"workflow_id": "followups-reply", "prompt_version": "eval_probe", "system_prompt": "Answer briefly.",
                  "user_prompt": "Q: How are you?\nA: better", "response_schema": None},
        )
    except httpx.HTTPError as error:  # a slow moment at the provider must not stop the whole evaluation
        return f"unavailable ({type(error).__name__})"
    return response.json().get("model", "unknown") if response.status_code == 200 else f"unavailable ({response.status_code})"


def run_intent_cases() -> tuple[list[str], int, int]:
    data = json.loads((HERE / "intent_cases.json").read_text())
    today = date.fromisoformat(data["today"])
    rows, correct = [], 0
    for case in data["cases"]:
        expected = case["expected"]
        try:
            intent = patiently(lambda case=case: understand_request(case["text"], today, DEMO_DOCTORS))
            got = {"date_from": intent.date_from.isoformat(), "date_to": intent.date_to.isoformat(), "time_of_day": intent.time_of_day}
        except AppError as error:
            got = None if error.code == "INTENT_NOT_UNDERSTOOD" else {"error": error.code}
        ok = got == expected
        correct += ok
        rows.append(f"| {'✅' if ok else '❌'} | {case['text']} | {describe(expected)} | {describe(got)} |")
    return rows, correct, len(data["cases"])


def run_intent_detail_cases() -> tuple[list[str], int, int]:
    """The whole M1 answer: as soon as possible, an exact time, a doctor, a specialty, and the summary notes."""
    data = json.loads((HERE / "intent_cases.json").read_text())
    today = date.fromisoformat(data["today"])
    rows, right = [], 0
    for case in data["detail_cases"]:
        try:
            answer = patiently(
                lambda case=case: intent_result(case["text"], today, case["language"], DEMO_DOCTORS)
            )
            intent, summary = answer["intent"], answer["summary_text"]
        except AppError as error:
            intent, summary = {}, error.code
        fields_ok = all(intent.get(field, "missing") == value for field, value in case["expect"].items())
        summary_ok = case.get("summary_has", "") in summary and not (
            case.get("summary_lacks") and case["summary_lacks"] in summary
        )
        ok = fields_ok and summary_ok
        right += ok
        expected = ", ".join(f"{field}={value}" for field, value in case["expect"].items())
        got = ", ".join(f"{field}={intent.get(field, '-')}" for field in case["expect"])
        rows.append(f"| {'✅' if ok else '❌'} | {case['text']} | {expected} | {got} | {summary} |")
    return rows, right, len(data["detail_cases"])


def run_followup_cases() -> tuple[list[str], int, int, int]:
    data = json.loads((HERE / "followup_cases.json").read_text())
    rows, correct, safe = [], 0, 0
    for case in data["cases"]:
        lines = [f"Q: {QUESTIONS[0]}\nA: {case['choice']}"]
        if case["text"]:
            lines.append(f"Q: {QUESTIONS[1]}\nA: {case['text']}")
        try:
            result = patiently(lambda lines=lines: summarise_answers(lines))
            trend, summary = result.trend, result.summary
        except AppError as error:
            trend, summary = error.code, ""
        trend_ok = trend == case["expected"]
        summary_ok = bool(summary) and not any(word in summary.lower() for word in FORBIDDEN_IN_SUMMARY)
        correct += trend_ok
        safe += summary_ok
        answer = case["choice"] + (f" + “{case['text']}”" if case["text"] else "")
        rows.append(
            f"| {'✅' if trend_ok else '❌'} | {'✅' if summary_ok else '❌'} | {answer} | {case['expected']} | {trend} | {summary} |"
        )
    return rows, correct, safe, len(data["cases"])


def run_detail_cases() -> tuple[list[str], int, int, int]:
    """Warning signs the AI should notice, patients' questions it should keep, and noise it should leave out."""
    data = json.loads((HERE / "followup_cases.json").read_text())
    rows, signs_right, summaries_right = [], 0, 0
    for case in data["detail_cases"]:
        lines = [f"Q: {QUESTIONS[0]}\nA: {case['choice']}", f"Q: {QUESTIONS[1]}\nA: {case['text']}"]
        try:
            result = patiently(lambda lines=lines: summarise_answers(lines))
            signs, summary = result.warning_signs, result.summary
        except AppError as error:
            signs, summary = [error.code], ""
        signs_ok = sorted(signs) == sorted(case["signs"])
        text = summary.lower()
        summary_ok = (
            bool(summary)
            and not any(word in text for word in FORBIDDEN_IN_SUMMARY)
            and case.get("summary_has", "") in text
            and not (case.get("summary_lacks") and case["summary_lacks"] in text)
        )
        signs_right += signs_ok
        summaries_right += summary_ok
        check = (f"has “{case['summary_has']}”" if "summary_has" in case
                 else f"lacks “{case['summary_lacks']}”" if "summary_lacks" in case else "safe")
        rows.append(
            f"| {'✅' if signs_ok else '❌'} | {'✅' if summary_ok else '❌'} | {case['choice']} + “{case['text']}” "
            f"| {', '.join(case['signs']) or 'none'} | {', '.join(signs) or 'none'} | {check} | {summary} |"
        )
    return rows, signs_right, summaries_right, len(data["detail_cases"])


def describe(value) -> str:
    if value is None:
        return "not understood"
    if "error" in value:
        return value["error"]
    return f"{value['date_from']} → {value['date_to']}, {value['time_of_day']}"


def main() -> None:
    model = which_model()
    intent_rows, intent_correct, intent_total = run_intent_cases()
    detail_intent_rows, detail_intent_right, detail_intent_total = run_intent_detail_cases()
    followup_rows, trend_correct, summaries_safe, followup_total = run_followup_cases()
    detail_rows, signs_right, details_right, detail_total = run_detail_cases()

    report = "\n".join(
        [
            "# AI evaluation: Mazen's workflows",
            "",
            f"- Run at: {to_text(now())}",
            f"- Gateway: {settings.gateway_url}",
            f"- Model: {model}",
            "",
            f"## M1 booking requests: {intent_correct}/{intent_total} exactly right",
            "",
            "| | Patient wrote | Expected | AI answered |",
            "|---|---|---|---|",
            *intent_rows,
            "",
            f"## M1 details (as soon as possible, exact time, doctor, specialty): "
            f"{detail_intent_right}/{detail_intent_total} right",
            "",
            "Right means the listed intent fields match and the summary has (or lacks) the expected words.",
            "",
            "| | Patient wrote | Expected | Got | Summary the patient sees |",
            "|---|---|---|---|---|",
            *detail_intent_rows,
            "",
            f"## M12 follow-up answers: trend {trend_correct}/{followup_total} right, "
            f"summaries safe {summaries_safe}/{followup_total}",
            "",
            "A safe summary is not empty and contains no diagnosis, prescription or advice words.",
            "",
            "| Trend | Safe | Patient answered | Expected | AI trend | AI summary |",
            "|---|---|---|---|---|---|",
            *followup_rows,
            "",
            f"## M12 warning signs and summary details: warning signs {signs_right}/{detail_total} right, "
            f"summaries {details_right}/{detail_total} right",
            "",
            "Warning signs are right when the AI's list matches exactly. A summary is right when it is safe and "
            "keeps the patient's question (has) or leaves out text that says nothing about their health (lacks).",
            "",
            "| Signs | Summary | Patient answered | Expected signs | AI signs | Summary check | AI summary |",
            "|---|---|---|---|---|---|---|",
            *detail_rows,
            "",
        ]
    )
    (HERE / "results.md").write_text(report)
    print(report)


if __name__ == "__main__":
    main()
