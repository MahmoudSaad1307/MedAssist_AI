"""Add doctor_schedules, doctor_time_off, and visits.appointment_id link.

Revision ID: 0003_doctor_schedules_and_alerts
Revises: 0002_clinic_tables
Create Date: 2026-12-05
"""
from __future__ import annotations

from alembic import op

revision = "0003_doctor_schedules_and_alerts"
down_revision = "0002_clinic_tables"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE visits ADD COLUMN IF NOT EXISTS appointment_id TEXT;

        CREATE TABLE IF NOT EXISTS doctor_schedules (
            schedule_id  TEXT PRIMARY KEY,
            doctor_id    TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            weekday      SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6),
            start_time   TIME NOT NULL,
            end_time     TIME NOT NULL,
            slot_minutes INT NOT NULL DEFAULT 30 CHECK (slot_minutes BETWEEN 10 AND 120),
            branch_id    TEXT,
            is_active    BOOLEAN NOT NULL DEFAULT TRUE,
            created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (end_time > start_time)
        );
        ALTER TABLE doctor_schedules ADD COLUMN IF NOT EXISTS weekday SMALLINT CHECK (weekday BETWEEN 0 AND 6);
        ALTER TABLE doctor_schedules ADD COLUMN IF NOT EXISTS branch_id TEXT;
        ALTER TABLE doctor_schedules ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        DO $$
        BEGIN
            IF EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = current_schema()
                  AND table_name = 'doctor_schedules'
                  AND column_name = 'day_of_week'
            ) THEN
                UPDATE doctor_schedules SET weekday = day_of_week WHERE weekday IS NULL;
                ALTER TABLE doctor_schedules ALTER COLUMN day_of_week DROP NOT NULL;
            END IF;
        END $$;
        CREATE INDEX IF NOT EXISTS idx_doctor_schedules_doctor ON doctor_schedules (doctor_id, weekday)
            WHERE is_active = TRUE;

        CREATE TABLE IF NOT EXISTS doctor_time_off (
            time_off_id TEXT PRIMARY KEY,
            doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
            start_at    TIMESTAMPTZ NOT NULL,
            end_at      TIMESTAMPTZ NOT NULL,
            reason      TEXT,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CHECK (end_at > start_at)
        );
        CREATE INDEX IF NOT EXISTS idx_doctor_time_off_range ON doctor_time_off (doctor_id, start_at, end_at);
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS doctor_time_off;
        DROP TABLE IF EXISTS doctor_schedules;
        """
    )
