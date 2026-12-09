"""appointment-automation: M2–M6 (api-contract.md Part 3)."""

from datetime import date, datetime, timedelta

import pytest

from app import db
from app.follow_up_automation import create_followups
from app.timeutil import now
from tests import _gateway_test_stub as stub
from tests.helpers import book, finish_visit, free_slot, reminders_of, tomorrow

APPOINTMENT_FIELDS = {"appointment_id", "patient_id", "doctor_id", "doctor_name", "start", "end", "status", "reminder_at"}


def slots(client, **request):
    return client.post("/appointments-slots", json=request)


def started_slot(minutes_ago: int) -> str:
    """A 30-minute slot that started some minutes ago. M2 never offers one, but a page left open might send it."""
    slot_id = f"slot_test_started_{minutes_ago}"
    start = now() - timedelta(minutes=minutes_ago)
    db.execute(
        """INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at) VALUES (%s, 'doc_003', %s, %s)
           ON CONFLICT (slot_id) DO UPDATE SET start_at = EXCLUDED.start_at, end_at = EXCLUDED.end_at""",
        [slot_id, start, start + timedelta(minutes=30)],
    )
    return slot_id


STARTED = {"error": "Invalid input", "code": "INVALID_INPUT", "details": ["slot_id: this slot has already started"]}


# ---------- M2: free slots ----------


def test_free_slots_have_exactly_the_contract_fields(client):
    day = tomorrow()
    response = slots(client, date_from=day, date_to=day, time_of_day="morning", doctor_id="doc_003")
    assert response.status_code == 200
    body = response.json()
    assert set(body) == {"items", "total"}
    assert body["total"] == len(body["items"]) == 6  # 09:00 to 11:30, one doctor
    first = body["items"][0]
    assert set(first) == {"slot_id", "doctor_id", "doctor_name", "start", "end"}
    assert first["slot_id"] == f"slot_{day.replace('-', '')}_0900_doc_003"
    assert first["start"] == f"{day}T09:00:00+02:00"
    assert first["end"] == f"{day}T09:30:00+02:00"


def test_free_slots_are_sorted_earliest_first(client):
    day = tomorrow()
    items = slots(client, date_from=day, date_to=day).json()["items"]
    starts = [item["start"] for item in items]
    assert starts == sorted(starts)
    assert len(items) == 110  # 22 slots a day for each of 5 doctors


@pytest.mark.parametrize(
    "time_of_day, expected",
    [("morning", 6), ("afternoon", 10), ("evening", 6), ("any", 22), (None, 22)],
)
def test_time_of_day_filter(client, time_of_day, expected):
    day = tomorrow()
    body = slots(client, date_from=day, date_to=day, time_of_day=time_of_day, doctor_id="doc_003").json()
    assert body["total"] == expected


def test_booked_slot_is_no_longer_free(client):
    slot = free_slot(client)
    book(client, slot=slot)
    day = tomorrow()
    free_ids = [item["slot_id"] for item in slots(client, date_from=day, date_to=day).json()["items"]]
    assert slot["slot_id"] not in free_ids


def test_no_free_slots_is_not_an_error(client):
    response = slots(client, date_from="2020-01-01", date_to="2020-01-02")
    assert response.status_code == 200
    assert response.json() == {"items": [], "total": 0}


def test_date_to_before_date_from_is_invalid_range(client):
    response = slots(client, date_from="2026-11-15", date_to="2026-11-09")
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_DATE_RANGE"


def test_range_longer_than_14_days_is_invalid(client):
    start = date.fromisoformat(tomorrow())
    assert slots(client, date_from=str(start), date_to=str(start + timedelta(days=14))).status_code == 200
    response = slots(client, date_from=str(start), date_to=str(start + timedelta(days=15)))
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_DATE_RANGE"


def test_unknown_doctor_is_404(client):
    day = tomorrow()
    response = slots(client, date_from=day, date_to=day, doctor_id="doc_999")
    assert response.status_code == 404
    assert response.json()["code"] == "DOCTOR_NOT_FOUND"


@pytest.mark.parametrize("bad", [{"date_from": "2026-13-01"}, {"time_of_day": "night"}])
def test_wrong_values_are_invalid_input(client, bad):
    response = slots(client, **{"date_from": "2026-11-09", "date_to": "2026-11-10", **bad})
    assert response.status_code == 400
    assert response.json()["code"] == "INVALID_INPUT"


# ---------- M3: book ----------


def test_booking_returns_201_with_the_appointment(client):
    slot = free_slot(client)
    response = client.post("/appointments-create", json={"patient_id": "pat_001", "slot_id": slot["slot_id"], "reason_text": None})
    assert response.status_code == 201
    appointment = response.json()
    assert set(appointment) == APPOINTMENT_FIELDS
    assert appointment["status"] == "booked"
    assert appointment["appointment_id"].startswith("apt_")
    assert appointment["start"] == slot["start"]
    assert appointment["doctor_name"] == "Dr. Tarek Mansour"
    start = datetime.fromisoformat(appointment["start"])
    assert datetime.fromisoformat(appointment["reminder_at"]) == start - timedelta(hours=24)


def test_booking_schedules_the_24_hour_reminder(client):
    appointment = book(client)
    [reminder] = reminders_of(client)
    assert reminder["type"] == "appointment"
    assert reminder["scheduled_at"] == appointment["reminder_at"]
    assert reminder["icon"] == "calendar"
    assert reminder["actions"] == ["confirm", "dismiss"]


def test_booking_is_audited_with_ids_only(client):
    appointment = book(client, reason_text="private reason")
    [record] = [r for r in stub.AUDIT_LOG if r["action"] == "appointment_booked"]
    assert record["entity_id"] == appointment["appointment_id"]
    assert record["actor"] == "pat_001"
    assert "private reason" not in str(record)


def test_booking_the_same_slot_twice_is_409(client):
    slot = free_slot(client)
    book(client, slot=slot)
    response = client.post("/appointments-create", json={"patient_id": "pat_002", "slot_id": slot["slot_id"]})
    assert response.status_code == 409
    assert response.json() == {"error": "Slot already taken", "code": "SLOT_TAKEN"}


def test_a_completed_visit_keeps_its_slot(client):
    slot = free_slot(client)
    finish_visit(book(client, slot=slot))
    response = client.post("/appointments-create", json={"patient_id": "pat_002", "slot_id": slot["slot_id"]})
    assert response.status_code == 409
    assert response.json()["code"] == "SLOT_TAKEN"
    day = tomorrow()
    free_ids = [item["slot_id"] for item in slots(client, date_from=day, date_to=day).json()["items"]]
    assert slot["slot_id"] not in free_ids


def test_booking_for_unknown_patient_is_404(client):
    response = client.post("/appointments-create", json={"patient_id": "pat_999", "slot_id": free_slot(client)["slot_id"]})
    assert response.status_code == 404
    assert response.json()["code"] == "PATIENT_NOT_FOUND"


@pytest.mark.parametrize("minutes_ago", [1, 120])  # still going, and long over
def test_a_slot_that_has_started_cannot_be_booked(client, minutes_ago):
    response = client.post("/appointments-create", json={"patient_id": "pat_001", "slot_id": started_slot(minutes_ago)})
    assert response.status_code == 400
    assert response.json() == STARTED
    create_followups()
    assert db.query_one("SELECT count(*) AS n FROM appointments")["n"] == 0
    assert db.query_one("SELECT count(*) AS n FROM followups")["n"] == 0  # no check-in for a visit that never happened


def test_booking_unknown_slot_is_404(client):
    response = client.post("/appointments-create", json={"patient_id": "pat_001", "slot_id": "slot_nope"})
    assert response.status_code == 404
    assert response.json()["code"] == "SLOT_NOT_FOUND"


# ---------- M4: list ----------


def test_list_is_sorted_and_filtered(client):
    later = book(client, slot=free_slot(client, index=5))
    earlier = book(client, slot=free_slot(client, index=0))
    client.post("/appointments-cancel", json={"appointment_id": later["appointment_id"], "patient_id": "pat_001"})

    everything = client.post("/appointments-list", json={"patient_id": "pat_001", "status": None}).json()
    assert [item["appointment_id"] for item in everything["items"]] == [earlier["appointment_id"], later["appointment_id"]]
    assert everything["total"] == 2
    assert set(everything["items"][0]) == APPOINTMENT_FIELDS

    cancelled = client.post("/appointments-list", json={"patient_id": "pat_001", "status": "cancelled"}).json()
    assert [item["appointment_id"] for item in cancelled["items"]] == [later["appointment_id"]]


def test_list_shows_only_that_patients_appointments(client):
    book(client, patient_id="pat_001")
    assert client.post("/appointments-list", json={"patient_id": "pat_002"}).json() == {"items": [], "total": 0}


def test_list_for_unknown_patient_is_404(client):
    response = client.post("/appointments-list", json={"patient_id": "pat_999"})
    assert response.status_code == 404
    assert response.json()["code"] == "PATIENT_NOT_FOUND"


# ---------- M5: cancel ----------


def test_cancel_frees_the_slot_and_removes_the_reminder(client):
    slot = free_slot(client)
    appointment = book(client, slot=slot)
    response = client.post("/appointments-cancel", json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001"})
    assert response.status_code == 200
    assert response.json() == {"appointment_id": appointment["appointment_id"], "status": "cancelled"}
    assert reminders_of(client) == []
    book(client, patient_id="pat_002", slot=slot)  # the slot can be booked again


def test_cancel_twice_is_already_cancelled(client):
    appointment = book(client)
    request = {"appointment_id": appointment["appointment_id"], "patient_id": "pat_001"}
    client.post("/appointments-cancel", json=request)
    response = client.post("/appointments-cancel", json=request)
    assert response.status_code == 409
    assert response.json()["code"] == "ALREADY_CANCELLED"


def test_cancel_someone_elses_appointment_is_not_found(client):
    appointment = book(client, patient_id="pat_001")
    response = client.post("/appointments-cancel", json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_002"})
    assert response.status_code == 404
    assert response.json()["code"] == "APPOINTMENT_NOT_FOUND"


def test_cancel_a_finished_visit_is_not_editable(client):
    appointment = book(client)
    finish_visit(appointment)
    response = client.post("/appointments-cancel", json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001"})
    assert response.status_code == 409
    assert response.json()["code"] == "APPOINTMENT_NOT_EDITABLE"


# ---------- M6: reschedule ----------


def test_reschedule_moves_the_slot_and_the_reminder(client):
    old_slot = free_slot(client, index=0)
    new_slot = free_slot(client, doctor_id="doc_004", index=3)
    appointment = book(client, slot=old_slot)

    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": new_slot["slot_id"]},
    )
    assert response.status_code == 200
    moved = response.json()
    assert set(moved) == APPOINTMENT_FIELDS
    assert moved["start"] == new_slot["start"]
    assert moved["doctor_id"] == "doc_004"
    assert datetime.fromisoformat(moved["reminder_at"]) == datetime.fromisoformat(new_slot["start"]) - timedelta(hours=24)

    [reminder] = reminders_of(client)
    assert reminder["scheduled_at"] == moved["reminder_at"]
    book(client, patient_id="pat_002", slot=old_slot)  # the old slot is free again


def test_reschedule_to_a_taken_slot_is_409(client):
    taken = free_slot(client, index=2)
    book(client, patient_id="pat_002", slot=taken)
    appointment = book(client, slot=free_slot(client, index=0))
    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": taken["slot_id"]},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "SLOT_TAKEN"


def test_reschedule_to_a_slot_that_has_started_is_refused(client):
    appointment = book(client)
    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": started_slot(120)},
    )
    assert response.status_code == 400
    assert response.json() == STARTED
    [unchanged] = client.post("/appointments-list", json={"patient_id": "pat_001"}).json()["items"]
    assert unchanged == appointment


def test_reschedule_only_moves_a_visit_later(client):
    """A visit only moves to a later time (Mazen, 2026-12-03). An earlier time, or its own, is a wrong value."""
    visit_slot = free_slot(client, index=3)
    appointment = book(client, slot=visit_slot)
    for slot in (free_slot(client, index=0), visit_slot):
        response = client.post(
            "/appointments-reschedule",
            json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": slot["slot_id"]},
        )
        assert response.status_code == 400
        assert response.json() == {
            "error": "Invalid input",
            "code": "INVALID_INPUT",
            "details": ["new_slot_id: the new time must be later than the visit"],
        }
    [unchanged] = client.post("/appointments-list", json={"patient_id": "pat_001"}).json()["items"]
    assert unchanged == appointment


def test_reschedule_to_unknown_slot_is_404(client):
    appointment = book(client)
    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": "slot_nope"},
    )
    assert response.status_code == 404
    assert response.json()["code"] == "SLOT_NOT_FOUND"


def test_reschedule_cancelled_appointment_is_not_editable(client):
    """M6 has no ALREADY_CANCELLED code, so a cancelled appointment is simply not editable."""
    appointment = book(client)
    client.post("/appointments-cancel", json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001"})
    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_001", "new_slot_id": free_slot(client)["slot_id"]},
    )
    assert response.status_code == 409
    assert response.json()["code"] == "APPOINTMENT_NOT_EDITABLE"


def test_reschedule_someone_elses_appointment_is_not_found(client):
    appointment = book(client, patient_id="pat_001")
    response = client.post(
        "/appointments-reschedule",
        json={"appointment_id": appointment["appointment_id"], "patient_id": "pat_002", "new_slot_id": free_slot(client)["slot_id"]},
    )
    assert response.status_code == 404
    assert response.json()["code"] == "APPOINTMENT_NOT_FOUND"


def test_list_marks_overdue_visit_completed_without_waiting_for_job(client):
    overdue = book(client, patient_id="pat_001", slot=free_slot(client, index=0))
    other_patient = book(client, patient_id="pat_002", slot=free_slot(client, index=1))
    db.execute(
        "UPDATE doctor_slots SET start_at = now() - interval '90 minutes', end_at = now() - interval '60 minutes' WHERE slot_id = ANY(%s)",
        [[overdue["slot_id"], other_patient["slot_id"]]],
    )

    [item] = client.post("/appointments-list", json={"patient_id": "pat_001"}).json()["items"]
    assert item["status"] == "completed"
    # Other patients' visits are reconciled when their own data is read (or by the background job).
    other_status = db.query_one("SELECT status FROM appointments WHERE appointment_id = %s", [other_patient["appointment_id"]])["status"]
    assert other_status == "booked"
