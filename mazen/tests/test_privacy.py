"""Privacy and safety rules from api-contract.md 2.7: no health details on the lock screen, in errors or in logs."""

import logging

from tests.helpers import (
    answer_checkin,
    book,
    finish_visit,
    free_slot,
    reminders_of,
    set_preferences,
)
from tests.test_reminders import medication_reminder_at

GENERIC_LOCK_SCREEN = {"You have a reminder in MedAssist", "لديك تذكير في MedAssist"}
SECRETS = ("Demo-Drug", "Sample-Tab", "10 mg", "chest pain")


def test_lock_screen_never_shows_health_details(client):
    for language in ("en", "ar"):
        set_preferences(client, format="audio", times=["08:00"], language=language)
        medication_reminder_at(8, 0)
        book(client)
        for reminder in reminders_of(client):
            assert reminder["lock_screen_text"] in GENERIC_LOCK_SCREEN
            assert not any(secret in reminder["lock_screen_text"] for secret in SECRETS)


def test_errors_never_echo_what_the_patient_wrote(client):
    slot = free_slot(client)
    book(client, slot=slot)
    response = client.post(
        "/appointments-create",
        json={"patient_id": "pat_002", "slot_id": slot["slot_id"], "reason_text": "chest pain"},
    )
    assert response.status_code == 409
    assert "chest pain" not in response.text

    response = client.post("/preferences-update", json={"patient_id": "pat_001", "format": "Demo-Drug"})
    assert response.status_code == 400
    assert "Demo-Drug" not in response.text


def test_logs_never_contain_health_details(client, caplog):
    caplog.set_level(logging.DEBUG)
    set_preferences(client, times=["08:00"])
    medication_reminder_at(8, 0)
    appointment = book(client, reason_text="chest pain")
    followup_id = finish_visit(appointment)
    answer_checkin(client, followup_id, choice="worse", text="chest pain at night")

    assert caplog.text  # something was logged
    for secret in SECRETS:
        assert secret not in caplog.text


def test_patient_never_learns_whether_they_were_flagged(client):
    worse = answer_checkin(client, finish_visit(book(client, slot=free_slot(client, index=0))), choice="worse").json()
    better = answer_checkin(client, finish_visit(book(client, slot=free_slot(client, index=1))), choice="better").json()
    worse.pop("followup_id")
    better.pop("followup_id")
    assert worse == better
