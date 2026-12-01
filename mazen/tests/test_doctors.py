"""The clinic's doctors (app/doctors.py): the same list as the team database and the website's clinic pages."""

from datetime import timedelta

from app import db
from app.doctors import DEMO_DOCTORS, SPECIALTIES, sync_demo_doctors
from app.seed import add_future_slots
from app.timeutil import now
from tests.helpers import tomorrow

TEAM_DOCTOR_IDS = ["doc_003", "doc_004", "doc_005", "doc_006", "doc_007"]


def test_the_doctors_are_the_team_list(client):
    rows = db.query(
        "SELECT doctor_id, doctor_name, doctor_name_ar, specialty, accepting_bookings FROM doctors ORDER BY doctor_id"
    )
    assert [row["doctor_id"] for row in rows] == TEAM_DOCTOR_IDS
    assert rows[0] == {
        "doctor_id": "doc_003",
        "doctor_name": "Dr. Tarek Mansour",
        "doctor_name_ar": "د. طارق منصور",
        "specialty": "Internal Medicine",
        "accepting_bookings": True,
    }
    assert [row["specialty"] for row in rows] == list(SPECIALTIES)  # one doctor for each specialty


def test_every_doctor_has_free_slots(client):
    day = tomorrow()
    items = client.post("/appointments-slots", json={"date_from": day, "date_to": day}).json()["items"]
    assert {item["doctor_id"] for item in items} == set(TEAM_DOCTOR_IDS)
    assert {item["doctor_name"] for item in items} == {doctor["doctor_name"] for doctor in DEMO_DOCTORS}


def test_a_doctor_not_in_the_list_stops_taking_bookings_but_keeps_past_visits(client):
    """Like doc_001 in a database made with the first demo data: one booked visit and some free slots."""
    soon = now() + timedelta(days=2)
    try:
        db.execute("INSERT INTO doctors (doctor_id, doctor_name) VALUES ('doc_old', 'Dr. Old Demo')")
        db.execute(
            """INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at) VALUES
                   ('slot_old_booked', 'doc_old', %(soon)s, %(soon)s + interval '30 minutes'),
                   ('slot_old_free', 'doc_old', %(soon)s + interval '1 hour', %(soon)s + interval '90 minutes')""",
            {"soon": soon},
        )
        db.execute(
            """INSERT INTO appointments (patient_id, doctor_id, slot_id, reminder_at)
               VALUES ('pat_001', 'doc_old', 'slot_old_booked', %s)""",
            [soon - timedelta(hours=24)],
        )

        sync_demo_doctors()
        add_future_slots()

        assert db.query_one("SELECT accepting_bookings FROM doctors WHERE doctor_id = 'doc_old'")["accepting_bookings"] is False
        slots = db.query("SELECT slot_id FROM doctor_slots WHERE doctor_id = 'doc_old'")
        assert slots == [{"slot_id": "slot_old_booked"}]  # the free slot is gone, no new ones were added
        assert db.query_one("SELECT count(*) AS n FROM appointments WHERE doctor_id = 'doc_old'")["n"] == 1
        assert db.query_one("SELECT count(*) AS n FROM doctors WHERE accepting_bookings")["n"] == len(TEAM_DOCTOR_IDS)
    finally:
        db.execute("DELETE FROM appointments WHERE doctor_id = 'doc_old'")
        db.execute("DELETE FROM doctor_slots WHERE doctor_id = 'doc_old'")
        db.execute("DELETE FROM doctors WHERE doctor_id = 'doc_old'")
