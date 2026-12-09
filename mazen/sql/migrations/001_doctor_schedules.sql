-- Add per-doctor schedule and time-off tables so future slots come from real schedules rather than hardcoded hours.
CREATE TABLE IF NOT EXISTS doctor_schedules (
    schedule_id  TEXT PRIMARY KEY,
    doctor_id    TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    weekday      SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
    start_time   TIME NOT NULL,
    end_time     TIME NOT NULL,
    slot_minutes INT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 120),
    branch_id    TEXT,
    is_active    BOOLEAN NOT NULL DEFAULT true,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_time > start_time)
);

CREATE TABLE IF NOT EXISTS doctor_time_off (
    time_off_id TEXT PRIMARY KEY,
    doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    start_at    TIMESTAMPTZ NOT NULL,
    end_at      TIMESTAMPTZ NOT NULL,
    reason      TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
    CHECK (end_at > start_at)
);
