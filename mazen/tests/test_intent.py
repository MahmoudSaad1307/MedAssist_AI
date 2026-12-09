"""M1: understand a booking request. The AI goes through the gateway's /api/llm (api-contract.md 5.2)."""

import pytest

from app import gateway
from app.errors import AppError
from tests import _gateway_test_stub as stub


def parse(client, text, language="en", today="2026-11-04"):
    return client.post(
        "/appointments-parse-intent",
        json={"patient_id": "pat_001", "text": text, "language": language, "today": today},
    )


def test_next_week_morning_has_the_contract_shape_with_a_saturday_to_friday_week(client):
    """The contract's example request. Its example answer shows Monday 9 to Sunday 15 Nov; the week starts on
    Saturday here, so M1 answers Saturday 7 to Friday 13 Nov, with the same fields."""
    response = parse(client, "next week in the morning")
    assert response.status_code == 200
    assert response.json() == {
        "intent": {
            "action": "book",
            "date_from": "2026-11-07",
            "date_to": "2026-11-13",
            "time_of_day": "morning",
            "doctor_id": None,
            "specialty": None,
        },
        "summary_text": "Sat 7 Nov to Fri 13 Nov, morning",
        "confidence": 0.9,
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
    assert calls == ["/internal-svc/llm", "/internal-svc/llm"]


def test_ai_specific_reason_from_gateway_is_preserved(client, monkeypatch):
    class FakeResp:
        status_code = 503

        @staticmethod
        def json():
            return {
                "code": "AI_UNAVAILABLE",
                "error": "Cloud LLM rate limit exceeded (HTTP 429, rate_limit_exceeded); retry-after wait exceeded",
            }

    monkeypatch.setattr(gateway.http, "post", lambda path, **kw: FakeResp())
    response = parse(client, "next week")
    assert response.status_code == 503
    assert response.json()["code"] == "AI_UNAVAILABLE"
    assert "429" in response.json()["error"]
    assert "rate limit" in response.json()["error"].lower()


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


# ---------- A fixed AI answer, changed per test ----------


def ai_answer(**changes):
    answer = {"found": True, "date_from": "2026-11-05", "date_to": "2026-11-05", "time_of_day": "any",
              "doctor_id": None, "specialty": None, "confidence": 0.9}
    return lambda request: {**answer, **changes}


def test_m1_sends_only_the_contracts_fields(client):
    """Mahmoud kept the contract as is (2026-12-01): no follow_up or any other extra field."""
    for text in ("I want to book tomorrow", "as soon as possible", "tomorrow at 4pm with Dr. Mona"):
        body = parse(client, text).json()
        assert set(body) == {"intent", "summary_text", "confidence"}
        assert set(body["intent"]) == {"action", "date_from", "date_to", "time_of_day", "doctor_id", "specialty"}


def test_an_ai_answer_with_an_old_missing_list_still_works(client, monkeypatch):
    """A gateway still using the older prompt may send "missing": it is ignored."""
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(missing=["time_of_day", "doctor"]))
    response = parse(client, "I want to book tomorrow")
    assert response.status_code == 200
    assert set(response.json()) == {"intent", "summary_text", "confidence"}


# ---------- As soon as possible, an exact time, the doctor and the specialty: contract fields only ----------

CONTRACT_INTENT_FIELDS = {"action", "date_from", "date_to", "time_of_day", "doctor_id", "specialty"}


def test_as_soon_as_possible_is_today_and_the_next_6_days(client):
    body = parse(client, "As soon as possible please, any doctor").json()
    assert set(body["intent"]) == CONTRACT_INTENT_FIELDS
    assert (body["intent"]["date_from"], body["intent"]["date_to"]) == ("2026-11-04", "2026-11-10")
    assert body["intent"]["time_of_day"] == "any"
    assert body["summary_text"] == "As soon as possible: Wed 4 Nov to Tue 10 Nov, any time"


def test_as_soon_as_possible_in_arabic(client):
    body = parse(client, "عايز أقرب موعد مع أي دكتور", language="ar").json()
    assert body["summary_text"] == "في أقرب وقت: الأربعاء 4 نوفمبر إلى الثلاثاء 10 نوفمبر، أي وقت"


def test_as_soon_as_possible_keeps_the_dates_the_patient_gave(client, monkeypatch):
    answer = ai_answer(as_soon_as_possible=True, date_from="2026-11-07", date_to="2026-11-13")
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    intent = parse(client, "the earliest slot next week").json()["intent"]
    assert (intent["date_from"], intent["date_to"]) == ("2026-11-07", "2026-11-13")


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


def test_a_time_without_a_day_says_any_day_so_the_page_can_ask_which_day(client, monkeypatch):
    """The contract has no field for "no day given", so the summary starts with "Any day:" and the page reads it."""
    answer = ai_answer(date_from=None, date_to=None, time_of_day="evening", clock_time="22:00")
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    body = parse(client, "I want to book with a doctor at 10 pm").json()
    assert body["summary_text"] == "Any day: Thu 5 Nov to Wed 11 Nov, evening, around 22:00"
    arabic = parse(client, "عايز أحجز الساعة 10 بالليل", language="ar").json()
    assert arabic["summary_text"] == "أي يوم: الخميس 5 نوفمبر إلى الأربعاء 11 نوفمبر، مساءً، حوالي الساعة 22:00"


def test_the_next_7_days_from_the_ai_itself_also_say_any_day(client, monkeypatch):
    answer = ai_answer(date_from="2026-11-05", date_to="2026-11-11", time_of_day="morning")
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    assert parse(client, "Can I come in the morning?").json()["summary_text"].startswith("Any day: ")


@pytest.mark.parametrize(("answer", "today"), [
    # next week asked on a Friday is also the next 7 days, but the patient named the week
    ({"whole_next_week": True, "date_from": "2026-11-07", "date_to": "2026-11-13"}, "2026-11-06"),
    ({"as_soon_as_possible": True, "date_from": None, "date_to": None}, "2026-11-04"),
    ({"date_from": "2026-11-05", "date_to": "2026-11-05"}, "2026-11-04"),  # tomorrow
])
def test_a_day_a_week_or_as_soon_as_possible_is_not_any_day(client, monkeypatch, answer, today):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(time_of_day="morning", **answer))
    summary = parse(client, "next week in the morning", today=today).json()["summary_text"]
    assert not summary.startswith("Any day")


@pytest.mark.parametrize(("ai_dates", "today", "week"), [
    (("2026-11-09", "2026-11-15"), "2026-11-04", ("2026-11-07", "2026-11-13")),  # a model counting Monday to Sunday
    ((None, None), "2026-11-04", ("2026-11-07", "2026-11-13")),
    (("2026-11-07", "2026-11-13"), "2026-11-04", ("2026-11-07", "2026-11-13")),
    ((None, None), "2026-11-06", ("2026-11-07", "2026-11-13")),  # asked on a Friday: from tomorrow
    ((None, None), "2026-11-07", ("2026-11-14", "2026-11-20")),  # asked on a Saturday: the Saturday after
    ((None, None), "2026-11-08", ("2026-11-14", "2026-11-20")),  # asked on a Sunday
])
def test_next_week_as_a_whole_is_saturday_to_friday_whatever_the_ai_counts(client, monkeypatch, ai_dates, today, week):
    answer = ai_answer(whole_next_week=True, date_from=ai_dates[0], date_to=ai_dates[1])
    monkeypatch.setattr(stub, "ask_fake_ai", answer)
    intent = parse(client, "أي يوم الأسبوع الجاي", language="ar", today=today).json()["intent"]
    assert (intent["date_from"], intent["date_to"]) == week


def test_one_day_next_week_keeps_that_day(client, monkeypatch):
    monkeypatch.setattr(stub, "ask_fake_ai", ai_answer(whole_next_week=False, date_from="2026-11-09", date_to="2026-11-09"))
    intent = parse(client, "next Monday morning").json()["intent"]
    assert (intent["date_from"], intent["date_to"]) == ("2026-11-09", "2026-11-09")

