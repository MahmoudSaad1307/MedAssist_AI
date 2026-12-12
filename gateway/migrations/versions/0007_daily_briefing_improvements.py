"""Store per-language daily briefings with audio duration and pending approvals count.

Additive and idempotent across public and sandbox schemas.

Revision ID: 0007_daily_briefing_improvements
Revises: 0006_karim_safety_review
Create Date: 2026-12-12
"""
from __future__ import annotations

from alembic import op

revision = "0007_daily_briefing_improvements"
down_revision = "0006_karim_safety_review"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE daily_briefings ADD COLUMN IF NOT EXISTS language TEXT NOT NULL DEFAULT 'ar';
        ALTER TABLE daily_briefings ADD COLUMN IF NOT EXISTS audio_duration_seconds DOUBLE PRECISION NOT NULL DEFAULT 0;
        ALTER TABLE daily_briefings ADD COLUMN IF NOT EXISTS pending_approvals_count INTEGER NOT NULL DEFAULT 0;

        UPDATE daily_briefings
        SET language = 'en'
        WHERE briefing_id LIKE '%\\_en' ESCAPE '\\'
          AND language <> 'en';

        DO $$
        DECLARE
            old_con TEXT;
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'daily_briefings'::regclass
                  AND conname = 'daily_briefings_language_check'
            ) THEN
                ALTER TABLE daily_briefings
                    ADD CONSTRAINT daily_briefings_language_check CHECK (language IN ('ar', 'en'));
            END IF;

            SELECT c.conname INTO old_con
            FROM pg_constraint c
            WHERE c.conrelid = 'daily_briefings'::regclass
              AND c.contype = 'u'
              AND array_length(c.conkey, 1) = 2
              AND (
                  SELECT array_agg(a.attname::text ORDER BY a.attname::text)
                  FROM unnest(c.conkey) AS k(attnum)
                  JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
              ) = ARRAY['briefing_date', 'doctor_id'];

            IF old_con IS NOT NULL THEN
                EXECUTE format('ALTER TABLE daily_briefings DROP CONSTRAINT %I', old_con);
            END IF;

            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'daily_briefings'::regclass
                  AND conname = 'uq_daily_briefings_doc_date_lang'
            ) THEN
                ALTER TABLE daily_briefings
                    ADD CONSTRAINT uq_daily_briefings_doc_date_lang
                    UNIQUE (doctor_id, briefing_date, language);
            END IF;
        END $$;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE daily_briefings DROP CONSTRAINT IF EXISTS uq_daily_briefings_doc_date_lang;
        ALTER TABLE daily_briefings DROP CONSTRAINT IF EXISTS daily_briefings_language_check;
        ALTER TABLE daily_briefings DROP COLUMN IF EXISTS pending_approvals_count;
        ALTER TABLE daily_briefings DROP COLUMN IF EXISTS audio_duration_seconds;
        ALTER TABLE daily_briefings DROP COLUMN IF EXISTS language;
        """
    )
