"""The clinic's doctors and their specialties: the same ids, names and specialties as the team database
(db/migrations/003_clinic_platform.sql) and the website's clinic pages. Synthetic demo data only.

    sync_doctors()        at start-up and every 10 minutes: the team's doctors (TEAM_SCHEMA), or DEMO_DOCTORS
    bookable_doctors()    the doctors patients can book now (M1 gives this list to the AI, the slot job uses it)
"""

import logging

from app import db
from app.config import settings
from app.team import team_doctors

log = logging.getLogger(__name__)

# Every specialty a doctor here has: English name (what M1 sends in intent.specialty) -> Arabic name.
SPECIALTIES = {
    "Internal Medicine": "الباطنة العامة",
    "Cardiology": "أمراض القلب والأوعية الدموية",
    "Endocrinology & Diabetes": "الغدد الصماء والسكري",
    "Pulmonology": "الأمراض الصدرية والتنفسية",
    "Pediatrics": "طب الأطفال وحديثي الولادة",
}

DEMO_DOCTORS = [
    {"doctor_id": "doc_003", "doctor_name": "Dr. Tarek Mansour", "doctor_name_ar": "د. طارق منصور",
     "specialty": "Internal Medicine"},
    {"doctor_id": "doc_004", "doctor_name": "Dr. Sarah El-Masry", "doctor_name_ar": "د. سارة المصري",
     "specialty": "Cardiology"},
    {"doctor_id": "doc_005", "doctor_name": "Dr. Ahmed Hassan", "doctor_name_ar": "د. أحمد حسن",
     "specialty": "Endocrinology & Diabetes"},
    {"doctor_id": "doc_006", "doctor_name": "Dr. Nada Abdelrahman", "doctor_name_ar": "د. ندى عبد الرحمن",
     "specialty": "Pulmonology"},
    {"doctor_id": "doc_007", "doctor_name": "Dr. Karim Farouk", "doctor_name_ar": "د. كريم فاروق",
     "specialty": "Pediatrics"},
]


def sync_doctors() -> None:
    """Make the doctors table match the clinic's doctors: the team's (TEAM_SCHEMA) when sharing the team's database,
    so a doctor the admin adds can be booked, otherwise DEMO_DOCTORS.

    sql/ only runs on a new database, so the new columns are added here too. A doctor who is not in the list, or who
    the team marks as not accepting bookings, stops taking bookings: their past appointments and follow-ups stay,
    but their free slots are removed and the slot job adds no new ones.
    """
    doctors = team_doctors()
    if doctors is None:
        if settings.is_production:
            log.warning("TEAM_SCHEMA doctors unavailable in production; skipping DEMO_DOCTORS fallback")
            return
        doctors = [dict(doctor, accepting_bookings=True) for doctor in DEMO_DOCTORS]
    elif not doctors and not settings.is_production:
        doctors = [dict(doctor, accepting_bookings=True) for doctor in DEMO_DOCTORS]
    with db.transaction() as conn:
        conn.execute(
            """ALTER TABLE doctors
                   ADD COLUMN IF NOT EXISTS doctor_name_ar TEXT,
                   ADD COLUMN IF NOT EXISTS specialty TEXT,
                   ADD COLUMN IF NOT EXISTS accepting_bookings BOOLEAN NOT NULL DEFAULT true"""
        )
        conn.cursor().executemany(
            """INSERT INTO doctors (doctor_id, doctor_name, doctor_name_ar, specialty, accepting_bookings)
               VALUES (%(doctor_id)s, %(doctor_name)s, %(doctor_name_ar)s, %(specialty)s, %(accepting_bookings)s)
               ON CONFLICT (doctor_id) DO UPDATE
               SET doctor_name = EXCLUDED.doctor_name, doctor_name_ar = EXCLUDED.doctor_name_ar,
                   specialty = EXCLUDED.specialty, accepting_bookings = EXCLUDED.accepting_bookings""",
            doctors,
        )
        conn.execute(
            "UPDATE doctors SET accepting_bookings = false WHERE NOT (doctor_id = ANY(%s))",
            [[doctor["doctor_id"] for doctor in doctors]],
        )
        conn.execute(
            """DELETE FROM doctor_slots s USING doctors d
               WHERE d.doctor_id = s.doctor_id AND NOT d.accepting_bookings
                 AND NOT EXISTS (SELECT 1 FROM appointments a WHERE a.slot_id = s.slot_id)"""
        )


def bookable_doctors() -> list[dict]:
    return db.query(
        """SELECT doctor_id, doctor_name, doctor_name_ar, specialty
           FROM doctors WHERE accepting_bookings ORDER BY doctor_id"""
    )
