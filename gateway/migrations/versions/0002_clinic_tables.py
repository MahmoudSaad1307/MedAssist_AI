"""Persist clinic directory, alerts, rules, review queue, and append-only audit log.

Revision ID: 0002_clinic_tables
Revises: 0001_baseline
Create Date: 2026-12-05
"""
from __future__ import annotations

from alembic import op

revision = "0002_clinic_tables"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE doctor_reviews ADD COLUMN IF NOT EXISTS patient_name TEXT;
        ALTER TABLE doctor_reviews ALTER COLUMN patient_id DROP NOT NULL;

        ALTER TABLE alerts ADD COLUMN IF NOT EXISTS patient_name TEXT;

        CREATE TABLE IF NOT EXISTS review_queue (
            item_id         TEXT PRIMARY KEY,
            entity_type     TEXT NOT NULL,
            entity_id       TEXT NOT NULL,
            patient_id      TEXT NOT NULL,
            patient_name    TEXT NOT NULL,
            title_ar        TEXT NOT NULL,
            preview_ar      TEXT NOT NULL,
            source_label_ar TEXT NOT NULL,
            review_status   TEXT NOT NULL DEFAULT 'pending'
                            CHECK (review_status IN ('pending', 'approved', 'rejected')),
            reviewed_by     TEXT,
            reviewed_at     TIMESTAMPTZ,
            created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        CREATE INDEX IF NOT EXISTS idx_review_queue_status ON review_queue (review_status, created_at DESC);

        CREATE OR REPLACE FUNCTION prevent_audit_log_mutation() RETURNS TRIGGER
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'audit_log is append-only; updates and deletes are forbidden';
        END;
        $$;

        DROP TRIGGER IF EXISTS trg_audit_log_append_only ON audit_log;
        CREATE TRIGGER trg_audit_log_append_only
            BEFORE UPDATE OR DELETE ON audit_log
            FOR EACH ROW EXECUTE FUNCTION prevent_audit_log_mutation();
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TRIGGER IF EXISTS trg_audit_log_append_only ON audit_log;
        DROP FUNCTION IF EXISTS prevent_audit_log_mutation();
        DROP TABLE IF EXISTS review_queue;
        """
    )
