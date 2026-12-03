"""The clinic's doctors and their specialties: the same ids, names and specialties as the team database
(db/migrations/003_clinic_platform.sql) and the website's clinic pages. Synthetic demo data only.

    sync_demo_doctors()   at start-up: writes DEMO_DOCTORS into this service's database, also one created earlier
    bookable_doctors()    the doctors patients can book now (M1 gives this list to the AI, the slot job uses it)
"""

from app import db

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


def sync_demo_doctors() -> None:
    """Make the doctors table match DEMO_DOCTORS.

    sql/ only runs on a new database, so the new columns are added here too. A doctor who is not in the list
    (doc_001 and doc_002 of the first demo data) stops taking bookings: their past appointments and follow-ups
    stay, but their free slots are removed and the slot job adds no new ones.
    """
    with db.transaction() as conn:
        conn.execute(
            """ALTER TABLE doctors
                   ADD COLUMN IF NOT EXISTS doctor_name_ar TEXT,
                   ADD COLUMN IF NOT EXISTS specialty TEXT,
                   ADD COLUMN IF NOT EXISTS accepting_bookings BOOLEAN NOT NULL DEFAULT true"""
        )
        conn.cursor().executemany(
            """INSERT INTO doctors (doctor_id, doctor_name, doctor_name_ar, specialty, accepting_bookings)
               VALUES (%(doctor_id)s, %(doctor_name)s, %(doctor_name_ar)s, %(specialty)s, true)
               ON CONFLICT (doctor_id) DO UPDATE
               SET doctor_name = EXCLUDED.doctor_name, doctor_name_ar = EXCLUDED.doctor_name_ar,
                   specialty = EXCLUDED.specialty, accepting_bookings = true""",
            DEMO_DOCTORS,
        )
        conn.execute(
            "UPDATE doctors SET accepting_bookings = false WHERE NOT (doctor_id = ANY(%s))",
            [[doctor["doctor_id"] for doctor in DEMO_DOCTORS]],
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
