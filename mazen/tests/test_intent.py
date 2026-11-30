"""M1: understand a booking request. The AI goes through the gateway's /api/llm (api-contract.md 5.2)."""

from app import gateway
from app.errors import AppError
from gateway_stub import main as stub


def parse(client, text, language="en", today="2026-11-04"):
    return client.post(
        "/appointments-parse-intent",
        json={"patient_id": "pat_001", "text": text, "language": language, "today": today},
    )


def test_next_week_morning_matches_the_contract_example(client):
    response = parse(client, "next week in the morning")
    assert response.status_code == 200
    assert response.json() == {
        "intent": {
            "action": "book",
            "date_from": "2026-11-09",
            "date_to": "2026-11-15",
            "time_of_day": "morning",
            "doctor_id": None,
            "specialty": None,
        },
        "summary_text": "Mon 9 Nov to Sun 15 Nov, morning",
        "confidence": 0.9,
        # The optional extra: no doctor was named, so the patient is asked (they may skip it).
        "follow_up": {
            "missing": ["doctor"],
            "question": "Would you like a particular doctor, or is any available doctor fine?",
        },
    }


def test_arabic_request_gets_an_arabic_summary(client):
    body = parse(client, "عايز ميعاد بكرة الصبح", language="ar").json()
    assert body["intent"]["date_from"] == body["intent"]["date_to"] == "2026-11-05"
    assert body["intent"]["time_of_day"] == "morning"
    assert body["summary_text"] == "الخميس 5 نوفمبر، صباحًا"


def test_text_without_any_date_or_time_is_not_understood(client):
    response = parse(client, "I would like to see a doctor")
    assert response.status_code == 422
    assert response.json()["code"] == "INTENT_NOT_UNDERSTOOD"


def test_text_longer_than_300_characters_is_invalid(client):
    response = parse(client, "x" * 301)
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


def test_ai_dates_in_the_wrong_order_are_invalid_output(client, monkeypatch):
    def backwards(request):
        return {"found": True, "date_from": "2026-11-15", "date_to": "2026-11-09", "time_of_day": "any",
                "doctor_id": None, "specialty": None, "confidence": 0.8}

    monkeypatch.setattr(stub, "ask_fake_ai", backwards)
    response = parse(client, "next week")
    assert response.status_code == 502
    assert response.json()["code"] == "AI_INVALID_OUTPUT"


def test_ai_answer_in_the_wrong_shape_is_invalid_output(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", lambda request: {"found": "maybe"})
    response = parse(client, "next week")
    assert response.status_code == 502
    assert response.json()["code"] == "AI_INVALID_OUTPUT"


def test_gateway_502_is_passed_on_without_another_retry(client, monkeypatch):
    calls = []

    def always_invalid(request):
        calls.append(request)
        raise AppError(502, "AI_INVALID_OUTPUT", "AI answer did not match the schema")

    monkeypatch.setattr(stub, "ask_fake_ai", always_invalid)
    response = parse(client, "next week")
    assert response.status_code == 502
    assert response.json()["code"] == "AI_INVALID_OUTPUT"
    assert len(calls) == 1  # the gateway already retried, so the service doesn't


def test_ai_down_is_retried_once_then_503(client, monkeypatch):
    calls = []
    real_post = gateway.http.post
    monkeypatch.setattr(gateway.http, "post", lambda path, **kw: calls.append(path) or real_post(path, **kw))
    stub.ai_switch["down"] = True

    response = parse(client, "next week")
    assert response.status_code == 503
    assert response.json() == {"error": "AI service is unavailable", "code": "AI_UNAVAILABLE"}
    assert calls == ["/api/llm", "/api/llm"]


def test_a_doctor_id_the_ai_made_up_is_dropped(client, monkeypatch):
    def with_doctor(doctor_id):
        return lambda request: {"found": True, "date_from": "2026-11-09", "date_to": "2026-11-09", "time_of_day": "any",
                                "doctor_id": doctor_id, "specialty": None, "confidence": 0.7}

    monkeypatch.setattr(stub, "ask_fake_ai", with_doctor("doc_999"))
    assert parse(client, "Monday").json()["intent"]["doctor_id"] is None

    monkeypatch.setattr(stub, "ask_fake_ai", with_doctor("doc_001"))
    assert parse(client, "Monday with Dr. Demo One").json()["intent"]["doctor_id"] == "doc_001"


def test_the_ai_never_sees_patient_ids_or_names(client, monkeypatch):
    prompts = []
    real = stub.ask_fake_ai
    monkeypatch.setattr(stub, "ask_fake_ai", lambda request: prompts.append(request.user_prompt) or real(request))
    parse(client, "tomorrow")
    assert "pat_001" not in prompts[0]
    assert "Demo Patient" not in prompts[0]


# ---------- Follow-up question: ask for what the patient left out ----------


def ai_answer(**changes):
    answer = {"found": True, "date_from": "2026-11-05", "date_to": "2026-11-05", "time_of_day": "any",
              "doctor_id": None, "specialty": None, "confidence": 0.9, "missing": []}
    return lambda request: {**answer, **changes}


def test_tomorrow_alone_asks_for_the_time_and_the_doctor(client):
    body = parse(client, "I want to book tomorrow").json()
    assert body["intent"]["date_from"] == "2026-11-05"
    assert body["follow_up"] == {
        "missing": ["time_of_day", "doctor"],
        "question": "What time of day suits you best (morning, afternoon or evening), "
        "and would you like a particular doctor?",
    }


def test_the_question_is_in_the_patients_language(client):
    body = parse(client, "عايز احجز بكرا", language="ar").json()
    assert body["follow_up"]["missing"] == ["time_of_day", "doctor"]
    assert body["follow_up"]["question"] == "ما الوقت المناسب لك (صباحًا، أو بعد الظهر، أو مساءً)؟ وهل تفضّل طبيبًا معيّنًا؟"


def test_the_request_with_the_patients_answers_needs_no_more_questions(client):
    body = parse(client, "I want to book tomorrow. Morning, any doctor is fine").json()
    assert body["intent"]["time_of_day"] == "morning"
    assert body["follow_up"] is None


def test_only_the_missing_part_is_asked_for(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(missing=["time_of_day"]))
    assert parse(client, "tomorrow with Dr. Demo One").json()["follow_up"] == {
        "missing": ["time_of_day"],
        "question": "What time of day suits you best: morning, afternoon or evening?",
    }


def test_the_ai_cannot_ask_for_what_it_already_found(client, monkeypatch):
    monkeypatch.setattr(
        stub, "ask_fake_ai", ai_answer(time_of_day="morning", doctor_id="doc_001", missing=["time_of_day", "doctor"])
    )
    assert parse(client, "tomorrow morning with Dr. Demo One").json()["follow_up"] is None


def test_an_ai_answer_without_the_missing_list_still_works(client, monkeypatch):
    answer = ai_answer()(None)
    del answer["missing"]  # e.g. a gateway prompt from before this change
    monkeypatch.setattr(stub, "ask_fake_ai", lambda request: answer)
    response = parse(client, "tomorrow")
    assert response.status_code == 200
    assert response.json()["follow_up"] is None
