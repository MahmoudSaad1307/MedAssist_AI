"""Small shortcuts the tests share."""

from datetime import datetime, timedelta

from app import db
from app.follow_up_automation import create_followups
from app.timeutil import now


def tomorrow() -> str:
    return (now().date() + timedelta(days=1)).isoformat()


def free_slot(client, day: str | None = None, doctor_id: str = "doc_003", index: int = 0) -> dict:
    day = day or tomorrow()
    response = client.post("/appointments-slots", json={"date_from": day, "date_to": day, "doctor_id": doctor_id})
    return response.json()["items"][index]


def book(client, patient_id: str = "pat_001", slot: dict | None = None, reason_text: str | None = None) -> dict:
    slot = slot or free_slot(client)
    response = client.post(
        "/appointments-create",
        json={"patient_id": patient_id, "slot_id": slot["slot_id"], "reason_text": reason_text},
    )
    assert response.status_code == 201, response.text
    return response.json()


def finish_visit(appointment: dict) -> str:
    """Pretend the visit is over: run the follow-up job just after the visit's end. Returns the follow-up id."""
    create_followups(current_time=datetime.fromisoformat(appointment["end"]) + timedelta(minutes=1))
    row = db.query_one("SELECT followup_id FROM followups WHERE appointment_id = %s", [appointment["appointment_id"]])
    return row["followup_id"]


def set_preferences(client, patient_id="pat_001", format="text", times=("09:00",), language="en") -> None:
    response = client.post(
        "/preferences-update",
        json={"patient_id": patient_id, "format": format, "times": list(times), "language": language},
    )
    assert response.status_code == 200, response.text


def reminders_of(client, patient_id: str = "pat_001", **filters) -> list[dict]:
    return client.post("/reminders-list", json={"patient_id": patient_id, **filters}).json()["items"]


def answer_checkin(client, followup_id, choice="worse", text="The pain is still there at night", language="en", patient_id="pat_001"):
    answers = [{"question_id": "q1", "input_method": "choice", "choice": choice, "text": None, "audio_url": None}]
    if text is not None:
        answers.append({"question_id": "q2", "input_method": "text", "choice": None, "text": text, "audio_url": None})
    return client.post(
        "/followups-reply",
        json={"followup_id": followup_id, "patient_id": patient_id, "language": language, "answers": answers},
    )


def doctor_list(client, doctor_id: str = "doc_003", **filters) -> list[dict]:
    return client.post("/followups-doctor-list", json={"doctor_id": doctor_id, **filters}).json()["items"]
