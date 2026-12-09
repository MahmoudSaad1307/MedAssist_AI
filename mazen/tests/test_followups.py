"""follow-up-automation: the job, M11, M12 (safety rule + AI), M13."""

import logging
from datetime import datetime, timedelta

import pytest

from app import db
from app.follow_up_automation import (
    create_followups,
    find_warning_signs,
    remind_unanswered_checkins,
    retry_missing_summaries,
)
from app.timeutil import now
from tests import _gateway_test_stub as stub
from tests.helpers import (
    answer_checkin,
    book,
    doctor_list,
    finish_visit,
    free_slot,
    reminders_of,
    set_preferences,
)

CHECKIN_FIELDS = {"followup_id", "visit_id", "status", "questions", "expires_at"}
DOCTOR_ITEM_FIELDS = {
    "followup_id", "patient_id", "patient_name", "answered_at", "trend",
    "flagged", "flag_reason", "ai_summary", "approval_status",
}


def get_checkin(client, followup_id, patient_id="pat_001"):
    return client.post("/followups-get", json={"followup_id": followup_id, "patient_id": patient_id})


def checkin_for(client, patient_id="pat_001") -> str:
    """Book a visit, let it end, and return the new follow-up id."""
    return finish_visit(book(client, patient_id=patient_id))


# ---------- The job that creates follow-ups ----------


def test_finished_visit_gets_a_checkin_and_a_reminder(client):
    appointment = book(client)
    followup_id = finish_visit(appointment)

    assert followup_id.startswith("fu_")
    listed = client.post("/appointments-list", json={"patient_id": "pat_001"}).json()["items"]
    assert listed[0]["status"] == "completed"
    assert {reminder["type"] for reminder in reminders_of(client)} == {"appointment", "followup"}
    checkin = get_checkin(client, followup_id).json()
    assert checkin["visit_id"] == appointment["appointment_id"].replace("apt_", "visit_")


def test_job_does_not_create_the_same_checkin_twice(client):
    appointment = book(client)
    finish_visit(appointment)
    finish_visit(appointment)
    assert db.query_one("SELECT count(*) AS n FROM followups")["n"] == 1


# ---------- The second reminder for a check-in nobody answered ----------


def checkin_reminders(followup_id: str) -> list[dict]:
    return db.query(
        "SELECT title, body_text, scheduled_at FROM reminders WHERE type = 'followup' AND source_id = %s ORDER BY scheduled_at",
        [followup_id],
    )


def test_an_unanswered_checkin_gets_one_more_reminder_after_3_days(client):
    followup_id = checkin_for(client)
    [first] = checkin_reminders(followup_id)

    remind_unanswered_checkins(first["scheduled_at"] + timedelta(days=2, hours=23))
    assert len(checkin_reminders(followup_id)) == 1  # not yet

    remind_unanswered_checkins(first["scheduled_at"] + timedelta(days=3))
    remind_unanswered_checkins(first["scheduled_at"] + timedelta(days=4))  # only once
    _, second = checkin_reminders(followup_id)
    closes = get_checkin(client, followup_id).json()["expires_at"][:10]
    assert second["title"] == "Your check-in is still open"
    assert second["body_text"] == f"Your doctor would still like to hear how you are. Please answer by {closes}."
    assert second["scheduled_at"] == first["scheduled_at"] + timedelta(days=3)

    shown = [reminder for reminder in reminders_of(client) if reminder["type"] == "followup"]
    assert [reminder["title"] for reminder in shown] == ["Your check-in is still open", "How are you feeling?"]
    assert {reminder["icon"] for reminder in shown} == {"clipboard"}


def test_the_second_reminder_is_in_the_patients_language(client):
    set_preferences(client, language="ar")
    followup_id = checkin_for(client)
    [first] = checkin_reminders(followup_id)
    remind_unanswered_checkins(first["scheduled_at"] + timedelta(days=3))
    _, second = checkin_reminders(followup_id)
    closes = get_checkin(client, followup_id).json()["expires_at"][:10]
    assert second["title"] == "المتابعة ما زالت مفتوحة"
    assert second["body_text"] == f"ما زال طبيبك يود معرفة حالك. من فضلك أجب حتى يوم {closes}."


def test_no_second_reminder_once_answered_or_closed(client):
    answered = finish_visit(book(client, slot=free_slot(client, index=0)))
    closed = finish_visit(book(client, slot=free_slot(client, index=1)))
    answer_checkin(client, answered)

    expires_at = datetime.fromisoformat(get_checkin(client, closed).json()["expires_at"])
    remind_unanswered_checkins(expires_at + timedelta(minutes=1))  # also more than 3 days after both reminders
    assert len(checkin_reminders(answered)) == 1
    assert len(checkin_reminders(closed)) == 1


# ---------- M11 ----------


def test_checkin_has_the_fixed_questions(client):
    response = get_checkin(client, checkin_for(client))
    assert response.status_code == 200
    checkin = response.json()
    assert set(checkin) == CHECKIN_FIELDS
    assert checkin["status"] == "pending"
    assert checkin["expires_at"].endswith("T23:59:00+02:00")
    q1, q2 = checkin["questions"]
    assert q1["type"] == "choice"
    assert [choice["value"] for choice in q1["choices"]] == ["better", "same", "worse"]
    assert q2 == {"question_id": "q2", "text": "Is there anything else you want your doctor to know?", "type": "free", "choices": []}


def test_checkin_is_in_the_patients_language(client):
    set_preferences(client, language="ar")
    q1 = get_checkin(client, checkin_for(client)).json()["questions"][0]
    assert q1["text"] == "كيف تشعر مقارنة بزيارتك الأخيرة؟"
    assert q1["choices"][2] == {"value": "worse", "label": "أسوأ"}


def test_someone_elses_checkin_is_not_found(client):
    response = get_checkin(client, checkin_for(client, "pat_001"), patient_id="pat_002")
    assert response.status_code == 404
    assert response.json()["code"] == "FOLLOWUP_NOT_FOUND"


def test_expired_checkin(client):
    followup_id = checkin_for(client)
    db.execute("UPDATE followups SET expires_at = now() - interval '1 minute' WHERE followup_id = %s", [followup_id])
    assert get_checkin(client, followup_id).json()["code"] == "FOLLOWUP_EXPIRED"
    response = answer_checkin(client, followup_id)
    assert response.status_code == 409
    assert response.json()["code"] == "FOLLOWUP_EXPIRED"


def test_answered_checkin_is_still_readable(client):
    followup_id = checkin_for(client)
    answer_checkin(client, followup_id)
    db.execute("UPDATE followups SET expires_at = now() - interval '1 minute' WHERE followup_id = %s", [followup_id])
    response = get_checkin(client, followup_id)
    assert response.status_code == 200
    assert response.json()["status"] == "answered"


# ---------- M12: the fixed safety rule ----------


def test_worse_is_flagged_and_the_patient_only_sees_a_calm_message(client):
    followup_id = checkin_for(client)
    response = answer_checkin(client, followup_id, choice="worse")
    assert response.status_code == 200
    assert response.json() == {
        "followup_id": followup_id,
        "status": "answered",
        "confirmation_message": "Thank you. Your doctor will review your answers.",
    }
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "worsening"
    assert item["flag_reason"] == "Patient reports symptoms are worse"
    assert item["ai_summary"].startswith("Patient says")
    assert item["approval_status"] == "draft"


def test_same_is_flagged_because_symptoms_persist(client):
    answer_checkin(client, checkin_for(client), choice="same", text=None)
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "same"


def test_better_is_not_flagged(client):
    answer_checkin(client, checkin_for(client), choice="better", text="All good, thank you")
    [item] = doctor_list(client)
    assert item["flagged"] is False
    assert item["trend"] == "improving"
    assert item["flag_reason"] is None


def test_the_ai_can_raise_a_flag(client):
    answer_checkin(client, checkin_for(client), choice="better", text="but the pain is still there at night")
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "improving"  # the patient's own choice stays the trend
    assert item["flag_reason"] == "Patient's answers suggest symptoms are getting worse"


def test_the_ai_can_never_remove_the_rules_flag(client, monkeypatch):
    monkeypatch.setattr(stub, "fake_summary", lambda prompt: {"trend": "improving", "summary": "Patient says they are fine."})
    answer_checkin(client, checkin_for(client), choice="worse")
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "worsening"


# ---------- M12: warning signs in the patient's own words ----------


@pytest.mark.parametrize(
    ("text", "signs"),
    [
        ("Much better, but I had chest pain last night", ["chest_pain"]),
        ("Sometimes I can’t breathe at night", ["breathing"]),  # a curly apostrophe, as phones type it
        ("There was blood when I cough", ["bleeding"]),
        ("I was feeling faint and passed out", ["fainting"]),
        ("My lips and tongue swelled after the new tablets; swollen lips all day", ["allergic_reaction"]),
        ("أحسن الحمد لله بس صدري بيوجعني بالليل", ["chest_pain"]),
        ("أُغمي عليّ امبارح", ["fainting"]),  # vowel marks and shadda are ignored
        ("مش قادرة اتنفس كويس", ["breathing"]),  # أ or ا, written either way
        ("chest pain and shortness of breath", ["chest_pain", "breathing"]),
        ("I feel fine, the rash is gone", []),
        ("الحمد لله تمام", []),
    ],
)
def test_warning_words(text, signs):
    assert find_warning_signs([text]) == signs


def test_a_warning_sign_flags_even_when_the_patient_feels_better(client, caplog):
    caplog.set_level(logging.WARNING)
    answer_checkin(client, checkin_for(client), choice="better", text="Much better, but I had chest pain last night")
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "improving"  # the patient's own choice stays the trend
    assert item["flag_reason"] == "Patient mentions: chest pain"
    assert "Doctor alert" in caplog.text
    assert "chest" not in caplog.text  # ids only in the log


def test_a_warning_sign_in_arabic(client):
    answer_checkin(client, checkin_for(client), choice="better", language="ar", text="أحسن الحمد لله بس أُغمي عليّ امبارح")
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["flag_reason"] == "Patient mentions: fainting"


def test_warning_signs_and_worse_are_both_named(client):
    answer_checkin(client, checkin_for(client), choice="worse", text="Chest pain and I can't breathe well")
    [item] = doctor_list(client)
    assert item["flag_reason"] == "Patient mentions: chest pain, trouble breathing; Patient reports symptoms are worse"


def test_warning_signs_flag_while_the_ai_is_down(client):
    stub.ai_switch["down"] = True
    response = answer_checkin(client, checkin_for(client), choice="better", text="I passed out at work")
    assert response.status_code == 503
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["flag_reason"] == "Patient mentions: fainting"


def test_the_ai_can_add_a_warning_sign_the_word_list_missed(client, monkeypatch, caplog):
    caplog.set_level(logging.WARNING)
    # "headache" isn't a warning sign the service knows, so it is dropped instead of failing the summary.
    ai_answer = {"trend": "improving", "summary": "Patient says they fell down.", "warning_signs": ["fainting", "headache"]}
    monkeypatch.setattr(stub, "fake_summary", lambda prompt: ai_answer)
    answer_checkin(client, checkin_for(client), choice="better", text="Everything went dark and I fell down")
    [item] = doctor_list(client)
    assert item["flagged"] is True
    assert item["trend"] == "improving"
    assert item["flag_reason"] == "AI notes a possible warning sign: fainting"
    assert "Doctor alert" in caplog.text


def test_the_ai_does_not_repeat_a_sign_the_word_list_found(client, monkeypatch):
    ai_answer = {"trend": "improving", "summary": "Patient says chest pain.", "warning_signs": ["chest_pain", "breathing"]}
    monkeypatch.setattr(stub, "fake_summary", lambda prompt: ai_answer)
    answer_checkin(client, checkin_for(client), choice="better", text="chest pain at night")
    [item] = doctor_list(client)
    assert item["flag_reason"] == "Patient mentions: chest pain; AI notes a possible warning sign: trouble breathing"


def test_an_ai_answer_without_warning_signs_still_works(client, monkeypatch):
    monkeypatch.setattr(stub, "fake_summary", lambda prompt: {"trend": "improving", "summary": "Patient says they are fine."})
    answer_checkin(client, checkin_for(client), choice="better", text="All good")
    [item] = doctor_list(client)
    assert item["flagged"] is False
    assert item["ai_summary"] == "Patient says they are fine."


def test_arabic_confirmation(client):
    response = answer_checkin(client, checkin_for(client), language="ar")
    assert response.json()["confirmation_message"] == "شكراً لك. سيراجع طبيبك إجاباتك."


def test_ai_down_saves_answers_flags_and_returns_503(client):
    followup_id = checkin_for(client)
    stub.ai_switch["down"] = True

    response = answer_checkin(client, followup_id, choice="worse")
    assert response.status_code == 503
    assert response.json()["code"] == "AI_UNAVAILABLE"

    [item] = doctor_list(client)
    assert item["flagged"] is True  # the safety rule worked without the AI
    assert item["ai_summary"] is None
    assert answer_checkin(client, followup_id).json()["code"] == "FOLLOWUP_ALREADY_ANSWERED"

    stub.ai_switch["down"] = False
    retry_missing_summaries()
    assert doctor_list(client)[0]["ai_summary"].startswith("Patient says")


def test_answering_twice_is_409(client):
    followup_id = checkin_for(client)
    answer_checkin(client, followup_id)
    response = answer_checkin(client, followup_id)
    assert response.status_code == 409
    assert response.json()["code"] == "FOLLOWUP_ALREADY_ANSWERED"


def test_voice_answer_uses_the_checked_transcript(client):
    followup_id = checkin_for(client)
    response = client.post(
        "/followups-reply",
        json={
            "followup_id": followup_id,
            "patient_id": "pat_001",
            "language": "en",
            "answers": [
                {"question_id": "q1", "input_method": "choice", "choice": "same", "text": None, "audio_url": None},
                {"question_id": "q2", "input_method": "voice", "choice": None, "text": "Still tired",
                 "audio_url": "https://example.local/audio/a.wav"},
            ],
        },
    )
    assert response.status_code == 200
    saved = db.query_one("SELECT text, audio_url FROM followup_answers WHERE question_id = 'q2'")
    assert saved == {"text": "Still tired", "audio_url": "https://example.local/audio/a.wav"}


@pytest.mark.parametrize(
    "answers",
    [
        [],
        [{"question_id": "q9", "input_method": "text", "text": "hello"}],  # unknown question
        [{"question_id": "q1", "input_method": "text", "text": "worse"}],  # choice question answered with text
        [{"question_id": "q1", "input_method": "choice", "choice": "worst"}],  # not an allowed choice
        [{"question_id": "q2", "input_method": "text", "text": "   "}],  # empty free text
        [{"question_id": "q1", "input_method": "choice", "choice": "worse"},
         {"question_id": "q1", "input_method": "choice", "choice": "better"}],  # answered twice
    ],
)
def test_bad_answers_are_invalid_input(client, answers):
    followup_id = checkin_for(client)
    response = client.post(
        "/followups-reply",
        json={"followup_id": followup_id, "patient_id": "pat_001", "language": "en", "answers": answers},
    )
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"
    assert get_checkin(client, followup_id).json()["status"] == "pending"  # nothing was saved


# ---------- M13 ----------


def test_doctor_list_fields_and_order(client):
    first = book(client, patient_id="pat_001", slot=free_slot(client, index=0))
    second = book(client, patient_id="pat_002", slot=free_slot(client, index=1))
    third = book(client, patient_id="pat_003", slot=free_slot(client, index=2))
    ids = [finish_visit(appointment) for appointment in (first, second, third)]
    answer_checkin(client, ids[0], choice="better", text="Fine")
    answer_checkin(client, ids[1], choice="worse", patient_id="pat_002")
    answer_checkin(client, ids[2], choice="better", text="Good", patient_id="pat_003")

    response = client.post("/followups-doctor-list", json={"doctor_id": "doc_003"})
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "total"}
    assert body["total"] == 3
    assert set(body["items"][0]) == DOCTOR_ITEM_FIELDS
    # flagged first, then newest first
    assert [item["followup_id"] for item in body["items"]] == [ids[1], ids[2], ids[0]]
    assert body["items"][0]["patient_name"] == "Demo Patient Two"


def test_doctor_list_filters(client):
    flagged_id = checkin_for(client, "pat_001")
    calm_id = finish_visit(book(client, patient_id="pat_002", slot=free_slot(client, index=4)))
    answer_checkin(client, flagged_id, choice="worse")

    assert [item["followup_id"] for item in doctor_list(client, flagged_only=True)] == [flagged_id]
    assert [item["followup_id"] for item in doctor_list(client, status="pending")] == [calm_id]
    assert len(doctor_list(client, limit=1)) == 1
    pending = doctor_list(client, status="pending")[0]
    assert pending["trend"] == "unknown"
    assert pending["answered_at"] is None


def test_other_or_unknown_doctor_sees_nothing(client):
    checkin_for(client)
    assert doctor_list(client, doctor_id="doc_004") == []
    response = client.post("/followups-doctor-list", json={"doctor_id": "doc_999"})
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0}


@pytest.mark.parametrize("limit", [0, 101])
def test_doctor_list_limit_out_of_range(client, limit):
    response = client.post("/followups-doctor-list", json={"doctor_id": "doc_003", "limit": limit})
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


# ---------- A check-in's reminders close when it needs no answer ----------


def followup_reminders(client) -> list[dict]:
    return [reminder for reminder in reminders_of(client) if reminder["type"] == "followup"]


def test_answering_a_checkin_closes_its_reminder(client):
    followup_id = finish_visit(book(client))
    [waiting] = followup_reminders(client)
    assert waiting["status"] in ("pending", "sent")

    answer_checkin(client, followup_id)
    [closed] = followup_reminders(client)
    assert closed["status"] == "acknowledged"
    assert closed["actions"] == []  # no buttons once it needs no answer


def test_ending_one_visit_early_leaves_the_others_and_reminds_now(client):
    """scripts/end_visit: only the named visit ends, and its check-in reminder is due now, not at the pretend time."""
    early = book(client, slot=free_slot(client, index=0))
    named = book(client, slot=free_slot(client, index=0))  # the next free slot, after the first one
    pretend = max(datetime.fromisoformat(early["end"]), datetime.fromisoformat(named["end"])) + timedelta(minutes=1)

    create_followups(current_time=pretend, only_appointment=named["appointment_id"], remind_at=now())

    rows = db.query(
        "SELECT appointment_id, status FROM appointments WHERE appointment_id = ANY(%s)",
        [[early["appointment_id"], named["appointment_id"]]],
    )
    statuses = {row["appointment_id"]: row["status"] for row in rows}
    assert statuses == {early["appointment_id"]: "booked", named["appointment_id"]: "completed"}
    [reminder] = followup_reminders(client)
    assert datetime.fromisoformat(reminder["scheduled_at"]) <= now()


def test_a_pretend_time_never_expires_checkins_early(client):
    followup_id = finish_visit(book(client))
    db.execute("UPDATE followups SET expires_at = now() + interval '1 hour' WHERE followup_id = %s", [followup_id])

    create_followups(current_time=now() + timedelta(days=2))  # as scripts/end_visit does for a later visit

    assert db.query_one("SELECT status FROM followups WHERE followup_id = %s", [followup_id])["status"] == "pending"


def test_an_expired_checkins_reminder_closes_as_dismissed(client):
    """The contract's M9 statuses have no "expired": the reminder is dismissed, so it leaves the patient's Active list."""
    followup_id = finish_visit(book(client))
    db.execute("UPDATE followups SET expires_at = now() - interval '1 minute' WHERE followup_id = %s", [followup_id])

    create_followups()  # the job that expires old check-ins
    [closed] = followup_reminders(client)
    assert closed["status"] == "dismissed"


def test_doctor_list_catches_up_overdue_visits_and_expired_checkins(client):
    overdue = book(client, patient_id="pat_001", slot=free_slot(client, doctor_id="doc_003", index=0))
    db.execute(
        "UPDATE doctor_slots SET start_at = now() - interval '90 minutes', end_at = now() - interval '60 minutes' WHERE slot_id = %s",
        [overdue["slot_id"]],
    )

    [pending] = doctor_list(client, doctor_id="doc_003", status="pending")
    assert pending["patient_id"] == "pat_001"

    db.execute("UPDATE followups SET expires_at = now() - interval '1 minute' WHERE followup_id = %s", [pending["followup_id"]])
    [expired] = doctor_list(client, doctor_id="doc_003", status="expired")
    assert expired["followup_id"] == pending["followup_id"]
