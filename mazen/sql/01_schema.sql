-- Mazen's tables: appointments, reminders and follow-ups.
-- The starting point. Don't edit it for a later change: add a numbered file to migrations/ (see its README),
-- which the service applies to every database when it starts.
-- Every allowed value comes from api-contract.md section 2.6.
-- Ids are text like 'apt_0001' (section 2.5).

-- Stand-in until Mahmoud's patient records exist.
CREATE TABLE patients (
    patient_id   TEXT PRIMARY KEY,
    patient_name TEXT NOT NULL
);

-- The rows are written by the service when it starts (app/doctors.py), the same doctors as the team database.
CREATE TABLE doctors (
    doctor_id          TEXT PRIMARY KEY,
    doctor_name        TEXT NOT NULL,
    doctor_name_ar     TEXT,
    specialty          TEXT,                         -- English name, e.g. 'Cardiology'
    accepting_bookings BOOLEAN NOT NULL DEFAULT true  -- false: keeps past visits, gets no new slots
);

-- Stand-in until Mahmoud's medications table exists.
CREATE TABLE medications (
    medication_id TEXT PRIMARY KEY,
    patient_id    TEXT NOT NULL REFERENCES patients,
    name          TEXT NOT NULL,
    dose          TEXT NOT NULL,
    active        BOOLEAN NOT NULL DEFAULT true
);

-- Bookable 30-minute slots. The service adds future slots itself (app/seed.py).
CREATE TABLE doctor_slots (
    slot_id   TEXT PRIMARY KEY,
    doctor_id TEXT NOT NULL REFERENCES doctors,
    start_at  TIMESTAMPTZ NOT NULL,
    end_at    TIMESTAMPTZ NOT NULL
);

CREATE SEQUENCE appointment_number;
CREATE TABLE appointments (
    appointment_id TEXT PRIMARY KEY DEFAULT 'apt_' || lpad(nextval('appointment_number')::text, 4, '0'),
    patient_id     TEXT NOT NULL REFERENCES patients,
    doctor_id      TEXT NOT NULL REFERENCES doctors,
    slot_id        TEXT NOT NULL REFERENCES doctor_slots,
    status         TEXT NOT NULL DEFAULT 'booked'
                   CHECK (status IN ('booked', 'cancelled', 'completed', 'missed')),
    reason_text    TEXT,                      -- private: never logged
    reminder_at    TIMESTAMPTZ NOT NULL,      -- 24 hours before the visit
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);
-- A slot holds one booking (booked, or completed once the visit is over). A second one fails,
-- which becomes SLOT_TAKEN (409). Cancelled or missed appointments free the slot.
CREATE UNIQUE INDEX one_booking_per_slot ON appointments (slot_id) WHERE status IN ('booked', 'completed');

-- No row means the patient uses the defaults from M7.
CREATE TABLE patient_preferences (
    patient_id TEXT PRIMARY KEY REFERENCES patients,
    format     TEXT NOT NULL CHECK (format IN ('text', 'visual', 'audio')),
    times      TEXT[] NOT NULL,
    language   TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE SEQUENCE reminder_number;
CREATE TABLE reminders (
    reminder_id      TEXT PRIMARY KEY DEFAULT 'rem_' || lpad(nextval('reminder_number')::text, 4, '0'),
    patient_id       TEXT NOT NULL REFERENCES patients,
    type             TEXT NOT NULL CHECK (type IN ('appointment', 'medication', 'followup')),
    source_id        TEXT NOT NULL,           -- the appointment, medication or follow-up it is about
    format           TEXT NOT NULL CHECK (format IN ('text', 'visual', 'audio')),
    language         TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    scheduled_at     TIMESTAMPTZ NOT NULL,
    status           TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending', 'sent', 'acknowledged', 'snoozed', 'dismissed')),
    title            TEXT NOT NULL,           -- the real details: shown only inside the app
    body_text        TEXT NOT NULL,
    icon             TEXT NOT NULL CHECK (icon IN ('pill', 'calendar', 'heart', 'clipboard')),
    audio_url        TEXT,
    audio_transcript TEXT,
    snoozed_until    TIMESTAMPTZ,
    sent_at          TIMESTAMPTZ,
    UNIQUE (type, source_id, scheduled_at)    -- stops the same reminder being created twice
);

-- The fixed, doctor-approved check-in questions (M11). The AI never invents questions.
CREATE TABLE followup_questions (
    question_id TEXT NOT NULL,
    language    TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    position    INT NOT NULL,
    text        TEXT NOT NULL,
    type        TEXT NOT NULL CHECK (type IN ('choice', 'free')),
    choices     JSONB NOT NULL DEFAULT '[]',
    PRIMARY KEY (question_id, language)
);

CREATE SEQUENCE followup_number;
CREATE TABLE followups (
    followup_id     TEXT PRIMARY KEY DEFAULT 'fu_' || lpad(nextval('followup_number')::text, 4, '0'),
    patient_id      TEXT NOT NULL REFERENCES patients,
    doctor_id       TEXT NOT NULL REFERENCES doctors,
    appointment_id  TEXT NOT NULL UNIQUE REFERENCES appointments,
    visit_id        TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered', 'expired')),
    expires_at      TIMESTAMPTZ NOT NULL,
    answered_at     TIMESTAMPTZ,
    trend           TEXT CHECK (trend IN ('improving', 'same', 'worsening', 'unknown')),
    flagged         BOOLEAN NOT NULL DEFAULT false,
    flag_reason     TEXT,
    ai_summary      TEXT,
    approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved')),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE followup_answers (
    followup_id  TEXT NOT NULL REFERENCES followups,
    question_id  TEXT NOT NULL,
    input_method TEXT NOT NULL CHECK (input_method IN ('text', 'choice', 'voice')),
    choice       TEXT CHECK (choice IN ('better', 'same', 'worse')),
    text         TEXT,
    audio_url    TEXT,
    PRIMARY KEY (followup_id, question_id)
);

-- Clinical check-in reference questions required in all environments (local, staging, production).
INSERT INTO followup_questions (question_id, language, position, text, type, choices) VALUES
    ('q1', 'en', 1, 'How are you feeling compared to your last visit?', 'choice',
     '[{"value": "better", "label": "Better"}, {"value": "same", "label": "The same"}, {"value": "worse", "label": "Worse"}]'),
    ('q1', 'ar', 1, 'كيف تشعر مقارنة بزيارتك الأخيرة؟', 'choice',
     '[{"value": "better", "label": "أفضل"}, {"value": "same", "label": "كما هو"}, {"value": "worse", "label": "أسوأ"}]'),
    ('q2', 'en', 2, 'Is there anything else you want your doctor to know?', 'free', '[]'),
    ('q2', 'ar', 2, 'هل هناك أي شيء آخر تريد أن يعرفه طبيبك؟', 'free', '[]')
ON CONFLICT (question_id, language) DO NOTHING;
