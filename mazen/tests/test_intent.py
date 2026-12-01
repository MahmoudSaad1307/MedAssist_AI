"""M1: understand a booking request. The AI goes through the gateway's /api/llm (api-contract.md 5.2)."""

import pytest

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

    monkeypatch.setattr(stub, "ask_fake_ai", with_doctor("doc_003"))
    assert parse(client, "Monday with Dr. Tarek").json()["intent"]["doctor_id"] == "doc_003"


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
    assert parse(client, "tomorrow with Dr. Tarek").json()["follow_up"] == {
        "missing": ["time_of_day"],
        "question": "What time of day suits you best: morning, afternoon or evening?",
    }


def test_the_ai_cannot_ask_for_what_it_already_found(client, monkeypatch):
    monkeypatch.setattr(
        stub, "ask_fake_ai", ai_answer(time_of_day="morning", doctor_id="doc_003", missing=["time_of_day", "doctor"])
    )
    assert parse(client, "tomorrow morning with Dr. Tarek").json()["follow_up"] is None


def test_an_ai_answer_without_the_missing_list_still_works(client, monkeypatch):
    answer = ai_answer()(None)
    del answer["missing"]  # e.g. a gateway prompt from before this change
    monkeypatch.setattr(stub, "ask_fake_ai", lambda request: answer)
    response = parse(client, "tomorrow")
    assert response.status_code == 200
    assert response.json()["follow_up"] is None


# ---------- As soon as possible, an exact time, the doctor and the specialty: contract fields only ----------

CONTRACT_INTENT_FIELDS = {"action", "date_from", "date_to", "time_of_day", "doctor_id", "specialty"}


def test_as_soon_as_possible_is_today_and_the_next_6_days(client):
    body = parse(client, "As soon as possible please, any doctor").json()
    assert set(body["intent"]) == CONTRACT_INTENT_FIELDS
    assert (body["intent"]["date_from"], body["intent"]["date_to"]) == ("2026-11-04", "2026-11-10")
    assert body["intent"]["time_of_day"] == "any"
    assert body["summary_text"] == "As soon as possible: Wed 4 Nov to Tue 10 Nov, any time"
    assert body["follow_up"] is None  # "as soon as possible" already answers when


def test_as_soon_as_possible_in_arabic(client):
    body = parse(client, "عايز أقرب موعد مع أي دكتور", language="ar").json()
    assert body["summary_text"] == "في أقرب وقت: الأربعاء 4 نوفمبر إلى الثلاثاء 10 نوفمبر، أي وقت"


def test_as_soon_as_possible_keeps_the_dates_the_patient_gave(client, monkeypatch):
    answer = ai_answer(as_soon_as_possible=True, date_from="2026-11-09", date_to="2026-11-15")
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    intent = parse(client, "the earliest slot next week").json()["intent"]
    assert (intent["date_from"], intent["date_to"]) == ("2026-11-09", "2026-11-15")


def test_as_soon_as_possible_works_even_when_the_ai_says_not_found(client, monkeypatch):
    answer = ai_answer(found=False, date_from=None, date_to=None, as_soon_as_possible=True)
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    assert parse(client, "first available").json()["intent"]["date_from"] == "2026-11-04"


def test_an_exact_time_sets_the_part_of_day_and_is_in_the_summary(client):
    body = parse(client, "tomorrow at 4pm with any doctor").json()
    assert body["intent"]["time_of_day"] == "afternoon"
    assert body["summary_text"] == "Thu 5 Nov, afternoon, around 16:00"
    arabic = parse(client, "بكرا الساعة 10 مع أي دكتور", language="ar").json()
    assert arabic["intent"]["time_of_day"] == "morning"
    assert arabic["summary_text"] == "الخميس 5 نوفمبر، صباحًا، حوالي الساعة 10:00"


def test_the_exact_time_wins_over_the_ais_part_of_day(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(time_of_day="morning", clock_time="18:30"))
    assert parse(client, "tomorrow at 6:30pm").json()["intent"]["time_of_day"] == "evening"


def test_a_time_the_ai_wrote_badly_is_dropped(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(time_of_day="afternoon", clock_time="4 pm"))
    assert parse(client, "tomorrow at 4pm").json()["summary_text"] == "Thu 5 Nov, afternoon"


def test_a_doctor_from_the_list_is_named_in_the_summary(client):
    body = parse(client, "tomorrow morning with Dr. Sarah").json()
    assert body["intent"]["doctor_id"] == "doc_004"
    assert body["summary_text"] == "Thu 5 Nov, morning, with Dr. Sarah El-Masry"
    arabic = parse(client, "بكرة الصبح مع د. سارة", language="ar").json()
    assert arabic["intent"]["doctor_id"] == "doc_004"
    assert arabic["summary_text"] == "الخميس 5 نوفمبر، صباحًا، مع د. سارة المصري"


def test_the_named_doctors_own_specialty_is_not_sent(client, monkeypatch):
    """gpt-oss-120b sometimes adds it from the doctor list; the contract wants it only if the patient asked."""
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(doctor_id="doc_004", doctor_named=True, specialty="Cardiology"))
    body = parse(client, "tomorrow with Dr. Sarah").json()
    assert body["intent"]["doctor_id"] == "doc_004"
    assert body["intent"]["specialty"] is None
    assert body["summary_text"] == "Thu 5 Nov, any time, with Dr. Sarah El-Masry"


def test_a_doctor_who_is_not_here_is_reported(client):
    body = parse(client, "tomorrow morning with Dr. Mona").json()
    assert body["intent"]["doctor_id"] is None
    assert body["summary_text"] == "Thu 5 Nov, morning. We couldn't find the doctor you named, so all doctors are shown."
    assert body["follow_up"] is None  # they named a doctor, so they aren't asked for one
    arabic = parse(client, "بكرة الصبح مع د. منى", language="ar").json()
    assert arabic["summary_text"] == "الخميس 5 نوفمبر، صباحًا. لم نجد الطبيب الذي ذكرته، لذلك نعرض كل الأطباء."


def test_a_specialty_uses_the_clinics_name(client):
    body = parse(client, "tomorrow morning, I need a cardiologist").json()
    assert body["intent"]["specialty"] == "Cardiology"
    assert body["intent"]["doctor_id"] is None  # contract: only if the patient named a doctor
    assert body["summary_text"] == "Thu 5 Nov, morning, Cardiology"
    arabic = parse(client, "بكرة الصبح عايز دكتور أطفال", language="ar").json()
    assert arabic["intent"]["specialty"] == "Pediatrics"
    assert arabic["summary_text"] == "الخميس 5 نوفمبر، صباحًا، تخصص طب الأطفال وحديثي الولادة"


@pytest.mark.parametrize(
    ("ai_specialty", "clinic_name"),
    [("cardiology", "Cardiology"), ("CARDIOLOGY", "Cardiology"), ("Endocrinology", "Endocrinology & Diabetes")],
)
def test_the_ais_specialty_is_matched_to_the_clinics_list(client, monkeypatch, ai_specialty, clinic_name):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(specialty=ai_specialty))
    assert parse(client, "tomorrow").json()["intent"]["specialty"] == clinic_name


def test_a_specialty_nobody_here_has_is_reported(client):
    body = parse(client, "tomorrow morning with a dermatologist").json()
    assert body["intent"]["specialty"] is None
    assert body["summary_text"] == (
        "Thu 5 Nov, morning. We don't have a doctor for the specialty you asked for, so all doctors are shown."
    )


def test_an_unknown_doctor_with_a_known_specialty(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(doctor_named=True, specialty="Cardiology"))
    body = parse(client, "tomorrow with the cardiologist Dr. Mona").json()
    assert body["summary_text"] == (
        "Thu 5 Nov, any time. We couldn't find the doctor you named, so Cardiology doctors are shown."
    )


def test_the_ai_gets_the_doctors_in_both_languages_and_the_specialties(client, monkeypatch):
    prompts = []
    real = stub.ask_fake_ai
    monkeypatch.setattr(stub, "ask_fake_ai", lambda request: prompts.append(request.user_prompt) or real(request))
    parse(client, "tomorrow")
    assert "doc_004 = Dr. Sarah El-Masry / د. سارة المصري (Cardiology)" in prompts[0]
    assert "Specialties: Internal Medicine; Cardiology; Endocrinology & Diabetes; Pulmonology; Pediatrics" in prompts[0]


@pytest.mark.parametrize("answer", [
    {"found": False, "time_of_day": "morning"},  # what gpt-oss-120b sometimes said for "Can I come in the morning?"
    {"found": True, "time_of_day": "morning"},
    {"found": False, "time_of_day": "any", "clock_time": "10:00"},
])
def test_a_time_without_a_date_is_the_next_7_days_whatever_the_ai_says(client, monkeypatch, answer):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(date_from=None, date_to=None, **answer))
    body = parse(client, "Can I come in the morning?").json()
    assert (body["intent"]["date_from"], body["intent"]["date_to"]) == ("2026-11-05", "2026-11-11")
    assert body["intent"]["time_of_day"] == "morning"


def test_no_date_and_no_time_is_still_not_understood(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(found=False, date_from=None, date_to=None))
    assert parse(client, "I would like to see a doctor").json()["code"] == "INTENT_NOT_UNDERSTOOD"

