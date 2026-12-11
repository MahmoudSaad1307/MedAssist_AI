"""Karim (K1/K2/S4): alert de-duplication columns, keyword/trend safety rules, starter rules.

Additive and idempotent: safe on a fresh database and on one that already received the old
db/migrations/06_karim_safety_review.sql by hand. Runs once per schema (public, sandbox); every
object name is unqualified so it resolves to the schema env.py put first on the search_path.

Revision ID: 0006_karim_safety_review
Revises: 0005_internal_console_flags
Create Date: 2026-12-10
"""
from __future__ import annotations

from alembic import op

revision = "0006_karim_safety_review"
down_revision = "0005_internal_console_flags"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        -- 1. Alerts remember what raised them, so one problem never opens two alerts
        ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_type TEXT;
        ALTER TABLE alerts ADD COLUMN IF NOT EXISTS source_id TEXT;
        ALTER TABLE alerts ADD COLUMN IF NOT EXISTS rule_id TEXT;
        ALTER TABLE alerts ADD COLUMN IF NOT EXISTS detected_by TEXT NOT NULL DEFAULT 'rule';

        DO $$
        BEGIN
            -- conrelid pins the check to THIS schema's alerts table (a name-only check would see
            -- public's constraint while migrating sandbox and wrongly skip it)
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint
                WHERE conrelid = 'alerts'::regclass AND conname = 'alerts_detected_by_check'
            ) THEN
                ALTER TABLE alerts ADD CONSTRAINT alerts_detected_by_check
                    CHECK (detected_by IN ('rule', 'ai', 'manual'));
            END IF;
        END $$;

        CREATE UNIQUE INDEX IF NOT EXISTS idx_alerts_open_dedupe
            ON alerts (source_type, source_id, rule_id)
            WHERE status IN ('open', 'acknowledged') AND source_id IS NOT NULL AND rule_id IS NOT NULL;
        CREATE INDEX IF NOT EXISTS idx_alerts_patient ON alerts (patient_id, created_at DESC);

        -- 2. Keyword and trend rules (numeric rules stay in rules_config)
        CREATE TABLE IF NOT EXISTS safety_text_rules (
            rule_id   TEXT PRIMARY KEY,
            rule_type TEXT NOT NULL CHECK (rule_type IN ('keyword', 'trend')),
            name_ar   TEXT NOT NULL,
            name_en   TEXT NOT NULL,
            config    JSONB NOT NULL,
            priority  TEXT NOT NULL CHECK (priority IN ('routine', 'elevated', 'urgent')),
            is_active BOOLEAN NOT NULL DEFAULT TRUE
        );
        """
    )

    # 3. Starter rules. Configuration, not patient data, so seeded here like any reference row.
    op.execute(
        """
        INSERT INTO rules_config
            (rule_id, rule_name_ar, rule_name_en, parameter, operator, threshold, unit, priority)
        VALUES ('rule_bp_systolic_urgent', 'ضغط الدم الانقباضي مرتفع جدًا',
                'Systolic blood pressure very high', 'bp_systolic', 'gte', 180, 'mmHg', 'urgent')
        ON CONFLICT (rule_id) DO NOTHING;

        INSERT INTO safety_text_rules (rule_id, rule_type, name_ar, name_en, config, priority)
        VALUES
        ('rule_followup_worse', 'trend', 'المريض يفيد بأن حالته أسوأ',
         'Patient reports they feel worse', '{"question_id": "q1", "choice": "worse"}'::jsonb, 'elevated'),
        ('rule_urgent_words_en', 'keyword', 'أعراض عاجلة في كلام المريض',
         'Urgent symptom words in patient text',
         '{"language": "en", "keywords": ["chest pain", "can''t breathe", "fainted", "short of breath", "shortness of breath", "passed out", "severe bleeding", "vomiting blood", "slurred speech", "want to die", "kill myself"]}'::jsonb,
         'urgent'),
        ('rule_urgent_words_ar', 'keyword', 'أعراض عاجلة في كلام المريض',
         'Urgent symptom words in patient text (Arabic)',
         '{"language": "ar", "keywords": ["ألم في الصدر", "لا أستطيع التنفس", "ضيق في التنفس", "إغماء", "أغمي علي", "نزيف شديد", "قيء دم"]}'::jsonb,
         'urgent')
        ON CONFLICT (rule_id) DO UPDATE SET
            name_ar = EXCLUDED.name_ar, name_en = EXCLUDED.name_en,
            config = EXCLUDED.config, priority = EXCLUDED.priority;
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TABLE IF EXISTS safety_text_rules;
        DELETE FROM rules_config WHERE rule_id = 'rule_bp_systolic_urgent';
        DROP INDEX IF EXISTS idx_alerts_open_dedupe;
        DROP INDEX IF EXISTS idx_alerts_patient;
        ALTER TABLE alerts DROP CONSTRAINT IF EXISTS alerts_detected_by_check;
        ALTER TABLE alerts DROP COLUMN IF EXISTS detected_by;
        ALTER TABLE alerts DROP COLUMN IF EXISTS rule_id;
        ALTER TABLE alerts DROP COLUMN IF EXISTS source_id;
        ALTER TABLE alerts DROP COLUMN IF EXISTS source_type;
        """
    )
