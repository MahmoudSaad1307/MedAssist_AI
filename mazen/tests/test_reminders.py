"""reminder-format-router (M7, M8) and medication-reminders (M9, M10, jobs)."""

from datetime import datetime, timedelta

import pytest

from app import db, gateway
from app.medication_reminders import generate_medication_reminders, reminders_due_now, send_due_reminders
from app.reminder_format_router import build_reminder, fill_missing_audio
from app.timeutil import EGYPT, now
from tests.helpers import book, finish_visit, reminders_of, set_preferences

REMINDER_FIELDS = {
    "reminder_id", "type", "source_id", "format", "scheduled_at", "status", "lock_screen_text",
    "title", "body_text", "icon", "audio", "actions",
}


def medication_reminder_at(hour: int = 8, minute: int = 0) -> datetime:
    """Run the medication job at a given time today, and return that time."""
    moment = datetime.combine(now().date(), datetime.min.time(), EGYPT).replace(hour=hour, minute=minute)
    generate_medication_reminders(current_time=moment)
    return moment


# ---------- M7 and M8: preferences ----------


def test_preferences_default_when_never_saved(client):
    response = client.post("/preferences-get", json={"patient_id": "pat_002"})
    assert response.status_code == 200
    assert response.json() == {"patient_id": "pat_002", "format": "text", "times": ["09:00"], "language": "en", "updated_at": None}


def test_save_preferences_returns_the_m7_shape(client):
    response = client.post(
        "/preferences-update",
        json={"patient_id": "pat_001", "format": "audio", "times": ["20:00", "08:00"], "language": "ar"},
    )
    assert response.status_code == 200
    saved = response.json()
    assert set(saved) == {"patient_id", "format", "times", "language", "updated_at"}
    assert saved["times"] == ["08:00", "20:00"]
    assert saved["updated_at"].endswith("+02:00")
    assert client.post("/preferences-get", json={"patient_id": "pat_001"}).json() == saved


@pytest.mark.parametrize(
    "bad",
    [
        {"format": "video"},
        {"times": []},
        {"times": ["08:00", "09:00", "10:00", "11:00", "12:00", "13:00", "14:00"]},  # 7 times
        {"times": ["08:00", "08:00"]},
        {"times": ["25:00"]},
        {"times": ["8:00"]},
        {"language": "fr"},
    ],
)
def test_wrong_preferences_are_invalid_input(client, bad):
    request = {"patient_id": "pat_001", "format": "text", "times": ["09:00"], "language": "en", **bad}
    response = client.post("/preferences-update", json=request)
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


@pytest.mark.parametrize("path", ["/preferences-get", "/preferences-update"])
def test_preferences_for_unknown_patient_are_404(client, path):
    response = client.post(path, json={"patient_id": "pat_999", "format": "text", "times": ["09:00"], "language": "en"})
    assert response.status_code == 404
    assert response.json()["code"] == "PATIENT_NOT_FOUND"


# ---------- Building reminders in the patient's format ----------


def test_text_reminder_has_no_audio(client):
    book(client)
    [reminder] = reminders_of(client)
    assert set(reminder) == REMINDER_FIELDS
    assert reminder["format"] == "text"
    assert reminder["audio"] == {"url": None, "transcript": None}
    assert reminder["lock_screen_text"] == "You have a reminder in MedAssist"


def test_each_reminder_says_what_it_is_about(client):
    """Contract 0.3: source_id is the check-in for a follow-up reminder and the appointment for an appointment one."""
    set_preferences(client, times=["08:00"])
    appointment = book(client)
    followup_id = finish_visit(appointment)
    medication_reminder_at(8, 0)

    about = {(reminder["type"], reminder["source_id"]) for reminder in reminders_of(client)}
    assert ("appointment", appointment["appointment_id"]) in about
    assert ("followup", followup_id) in about
    # Medication ids are this service's stand-ins, so they stay out of the contract.
    assert {source for kind, source in about if kind == "medication"} == {None}


def test_audio_reminder_always_has_a_transcript(client):
    set_preferences(client, format="audio", language="ar")
    book(client)
    [reminder] = reminders_of(client)
    assert reminder["format"] == "audio"
    assert reminder["audio"]["url"].startswith("http://gateway-stub/audio/")
    assert reminder["audio"]["transcript"] == f"{reminder['title']}. {reminder['body_text']}"
    assert reminder["title"] == "تذكير بموعد"
    assert reminder["lock_screen_text"] == "لديك تذكير في MedAssist"


def test_transcript_has_no_stray_full_stop_after_a_question(client):
    set_preferences(client, format="audio")
    appointment = book(client)
    finish_visit(appointment)
    [checkin_reminder] = [r for r in reminders_of(client) if r["type"] == "followup"]
    visit_day = appointment["start"][:10]
    assert checkin_reminder["audio"]["transcript"] == (
        f"How are you feeling? Dr. Tarek Mansour would like a short check-in after your visit on {visit_day}."
    )


def test_arabic_reminders_name_the_doctor_in_arabic(client):
    set_preferences(client, language="ar")
    appointment = book(client)
    finish_visit(appointment)
    visit_day = appointment["start"][:10]
    body = {reminder["type"]: reminder["body_text"] for reminder in reminders_of(client)}
    assert body["appointment"].startswith("لديك موعد مع د. طارق منصور يوم")
    assert body["followup"] == f"يود د. طارق منصور متابعة قصيرة بعد زيارتك يوم {visit_day}."


def test_format_is_fixed_when_the_reminder_is_created(client):
    set_preferences(client, format="visual")
    book(client)
    set_preferences(client, format="audio")
    [reminder] = reminders_of(client)
    assert reminder["format"] == "visual"


def test_audio_is_retried_when_text_to_speech_was_down(client, monkeypatch):
    set_preferences(client, format="audio")
    monkeypatch.setattr(gateway, "tts", lambda text, language: None)
    book(client)
    [reminder] = reminders_of(client)
    assert reminder["format"] == "audio"
    assert reminder["audio"] == {"url": None, "transcript": None}

    monkeypatch.undo()
    fill_missing_audio()
    [reminder] = reminders_of(client)
    assert reminder["audio"]["url"].startswith("http://gateway-stub/audio/")
    assert reminder["audio"]["transcript"]


# ---------- M9: list ----------


def test_list_is_newest_first_and_respects_limit(client):
    with db.transaction() as conn:
        for hour in range(21):
            build_reminder(conn, "pat_001", "medication", "med_001", datetime(2026, 11, 1, hour, tzinfo=EGYPT),
                           {"medication_name": "Demo-Drug", "dose": "10 mg"})
    everything = client.post("/reminders-list", json={"patient_id": "pat_001"}).json()
    assert everything["total"] == len(everything["items"]) == 20  # default limit
    times = [item["scheduled_at"] for item in everything["items"]]
    assert times == sorted(times, reverse=True)
    assert client.post("/reminders-list", json={"patient_id": "pat_001", "limit": 5}).json()["total"] == 5


@pytest.mark.parametrize("limit", [0, 51])
def test_limit_out_of_range_is_invalid(client, limit):
    response = client.post("/reminders-list", json={"patient_id": "pat_001", "limit": limit})
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


def test_list_filters_by_status(client):
    book(client)
    assert reminders_of(client, status="sent") == []
    assert len(reminders_of(client, status="pending")) == 1


def test_list_for_unknown_patient_is_404(client):
    response = client.post("/reminders-list", json={"patient_id": "pat_999"})
    assert response.status_code == 404
    assert response.json()["code"] == "PATIENT_NOT_FOUND"


# ---------- M10: answer a reminder ----------


def answer(client, reminder_id, action, snooze_minutes=None, patient_id="pat_001"):
    return client.post(
        "/reminders-ack",
        json={"reminder_id": reminder_id, "patient_id": patient_id, "action": action, "snooze_minutes": snooze_minutes},
    )


@pytest.mark.parametrize("action, status", [("taken", "acknowledged"), ("confirm", "acknowledged"), ("dismiss", "dismissed")])
def test_answers_map_to_statuses(client, action, status):
    book(client)
    [reminder] = reminders_of(client)
    response = answer(client, reminder["reminder_id"], action)
    assert response.status_code == 200
    assert response.json() == {"reminder_id": reminder["reminder_id"], "status": status, "next_scheduled_at": None}
    assert reminders_of(client)[0]["actions"] == []  # no buttons once answered


def test_snooze_sets_the_next_time(client):
    book(client)
    [reminder] = reminders_of(client)
    before = now()
    body = answer(client, reminder["reminder_id"], "snooze", 15).json()
    assert body["status"] == "snoozed"
    next_time = datetime.fromisoformat(body["next_scheduled_at"])
    assert timedelta(minutes=15) <= next_time - before <= timedelta(minutes=15, seconds=5)


@pytest.mark.parametrize("minutes", [None, 7])
def test_snooze_needs_allowed_minutes(client, minutes):
    book(client)
    [reminder] = reminders_of(client)
    response = answer(client, reminder["reminder_id"], "snooze", minutes)
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


def test_answering_twice_is_already_handled(client):
    book(client)
    [reminder] = reminders_of(client)
    answer(client, reminder["reminder_id"], "dismiss")
    response = answer(client, reminder["reminder_id"], "taken")
    assert response.status_code == 409
    assert response.json()["code"] == "REMINDER_ALREADY_HANDLED"


def test_a_snoozed_reminder_can_still_be_answered(client):
    book(client)
    [reminder] = reminders_of(client)
    answer(client, reminder["reminder_id"], "snooze", 5)
    assert answer(client, reminder["reminder_id"], "taken").status_code == 200


@pytest.mark.parametrize("reminder_id, patient_id", [("rem_9999", "pat_001"), (None, "pat_002")])
def test_unknown_or_other_patients_reminder_is_not_found(client, reminder_id, patient_id):
    book(client, patient_id="pat_001")
    reminder_id = reminder_id or reminders_of(client)[0]["reminder_id"]
    response = answer(client, reminder_id, "taken", patient_id=patient_id)
    assert response.status_code == 404
    assert response.json()["code"] == "REMINDER_NOT_FOUND"


# ---------- Jobs ----------


def test_medication_reminder_is_created_at_the_patients_time(client):
    set_preferences(client, times=["08:00", "20:00"])
    moment = medication_reminder_at(8, 0)
    [reminder] = reminders_of(client)
    assert reminder["type"] == "medication"
    assert reminder["icon"] == "pill"
    assert reminder["actions"] == ["taken", "snooze"]
    assert reminder["body_text"] == "Take Demo-Drug 10 mg with water."
    assert datetime.fromisoformat(reminder["scheduled_at"]) == moment


def test_the_minute_job_sends_a_dose_at_its_own_minute(client):
    """Created and sent in the same run, so a dose at 08:00 is sent at 08:00 (it used to wait for the next run)."""
    set_preferences(client, times=["08:00"])
    moment = datetime.combine(now().date(), datetime.min.time(), EGYPT).replace(hour=8)
    reminders_due_now(current_time=moment)
    [reminder] = reminders_of(client)
    assert reminder["status"] == "sent"
    assert datetime.fromisoformat(reminder["scheduled_at"]) == moment


def test_medication_reminder_is_not_created_twice(client):
    set_preferences(client, times=["08:00"])
    medication_reminder_at(8, 0)
    medication_reminder_at(8, 1)  # the next minute: still inside the catch-up window
    assert len(reminders_of(client)) == 1


def test_no_medication_reminder_outside_the_patients_times(client):
    set_preferences(client, times=["08:00"])
    medication_reminder_at(8, 10)
    medication_reminder_at(7, 59)
    assert reminders_of(client) == []


def test_patients_without_preferences_get_the_default_time(client):
    medication_reminder_at(9, 0)  # the default is 09:00
    assert len(reminders_of(client, patient_id="pat_001")) == 1
    assert len(reminders_of(client, patient_id="pat_002")) == 1
    assert reminders_of(client, patient_id="pat_003") == []  # no medications


def test_due_reminders_are_sent_and_future_ones_wait(client):
    set_preferences(client, times=["08:00"])
    moment = medication_reminder_at(8, 0)
    book(client)  # its reminder is due tomorrow-ish, after `moment`

    send_due_reminders(current_time=moment)
    statuses = {item["type"]: item["status"] for item in reminders_of(client)}
    assert statuses == {"medication": "sent", "appointment": "pending"}


def test_snoozed_reminder_comes_back_after_the_snooze(client):
    set_preferences(client, times=["08:00"])
    medication_reminder_at(8, 0)
    [reminder] = reminders_of(client)
    answer(client, reminder["reminder_id"], "snooze", 5)

    send_due_reminders(current_time=now() + timedelta(minutes=4))
    assert reminders_of(client)[0]["status"] == "snoozed"
    send_due_reminders(current_time=now() + timedelta(minutes=6))
    assert reminders_of(client)[0]["status"] == "sent"


def test_list_reminders_sends_due_reminders_when_jobs_enabled(client, monkeypatch):
    from app.config import settings

    set_preferences(client, times=["08:00"])
    medication_reminder_at(8, 0)
    db.execute("UPDATE reminders SET scheduled_at = now() - interval '1 minute' WHERE patient_id = 'pat_001'")

    monkeypatch.setattr(settings, "run_jobs", True)
    [reminder] = reminders_of(client)
    assert reminder["status"] == "sent"
