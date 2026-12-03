"""Demo helper: pretend a visit is over, so its follow-up check-in exists right away.

Normally the follow-up job waits for the visit's real end time. For a demo or a manual test, run:

    uv run python -m scripts.end_visit apt_0001

It runs the follow-up job as if the time were just after that visit's end, for that visit only: other booked
visits keep their real end time. The check-in's reminder is due at once, so it is sent within a minute. Uses the
database in .env, and the gateway too if the patient prefers audio.
"""

import sys
from datetime import timedelta

from app import db
from app.follow_up_automation import create_followups
from app.timeutil import now


def end_visit(appointment_id: str) -> None:
    visit = db.query_one(
        """SELECT a.status, s.end_at FROM appointments a
           JOIN doctor_slots s ON s.slot_id = a.slot_id
           WHERE a.appointment_id = %s""",
        [appointment_id],
    )
    if visit is None:
        sys.exit(f"No appointment {appointment_id}")
    if visit["status"] not in ("booked", "completed"):
        sys.exit(f"Appointment {appointment_id} is {visit['status']}, so it gets no follow-up")

    create_followups(current_time=visit["end_at"] + timedelta(minutes=1), only_appointment=appointment_id, remind_at=now())
    followup = db.query_one(
        "SELECT followup_id, patient_id FROM followups WHERE appointment_id = %s",
        [appointment_id],
    )
    print(f"Visit {appointment_id} is completed. Follow-up {followup['followup_id']} for {followup['patient_id']}.")
    print(f"Open it on the website: http://localhost:3000/followups?followup_id={followup['followup_id']}")
    print("Or open Follow-ups in the sidebar, or the check-in's reminder on Reminders (sent within a minute).")
    if followup["patient_id"] != "pat_001":
        print(f"Note: sign in on the website as {followup['patient_id']} to open it (the demo patient is pat_001).")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: uv run python -m scripts.end_visit <appointment_id>")
    db.open_pool()
    try:
        end_visit(sys.argv[1])
    finally:
        db.close_pool()
