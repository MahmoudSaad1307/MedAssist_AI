"""Demo time slots: every doctor who takes bookings, every day for the next 21 days, 09:00 to 19:30, 30 minutes.

Runs when the service starts and once a day, so there are always free slots to book. Synthetic data only.
"""

from datetime import date, datetime, time, timedelta

from app import db
from app.doctors import bookable_doctors
from app.timeutil import EGYPT, now

DAYS_AHEAD = 21
FIRST_SLOT = time(9, 0)
LAST_SLOT = time(19, 30)
SLOT_LENGTH = timedelta(minutes=30)


def add_future_slots(today: date | None = None) -> None:
    today = today or now().date()
    doctors = [doctor["doctor_id"] for doctor in bookable_doctors()]

    slots = []
    for day_number in range(DAYS_AHEAD):
        start = datetime.combine(today + timedelta(days=day_number), FIRST_SLOT, EGYPT)
        while start.time() <= LAST_SLOT:
            for doctor_id in doctors:
                slot_id = f"slot_{start:%Y%m%d_%H%M}_{doctor_id}"  # like slot_20261110_0900_doc_003
                slots.append((slot_id, doctor_id, start, start + SLOT_LENGTH))
            start += SLOT_LENGTH

    with db.transaction() as conn:
        conn.cursor().executemany(
            """INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at)
               VALUES (%s, %s, %s, %s)
               ON CONFLICT (slot_id) DO NOTHING""",
            slots,
        )
