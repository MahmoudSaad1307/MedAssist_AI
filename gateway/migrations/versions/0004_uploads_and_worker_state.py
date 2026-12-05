"""Add updated_at trigger and 'uploading' status on medical_documents for durable worker & signed uploads.

Revision ID: 0004_uploads_and_worker_state
Revises: 0003_doctor_schedules_and_alerts
Create Date: 2026-12-05
"""
from __future__ import annotations

from alembic import op

revision = "0004_uploads_and_worker_state"
down_revision = "0003_doctor_schedules_and_alerts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE medical_documents
            ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

        ALTER TABLE medical_documents
            DROP CONSTRAINT IF EXISTS medical_documents_status_check;

        ALTER TABLE medical_documents
            ADD CONSTRAINT medical_documents_status_check
            CHECK (status IN ('uploading', 'uploaded', 'processing', 'needs-review', 'validated', 'failed'));

        CREATE INDEX IF NOT EXISTS idx_med_docs_stale_processing
            ON medical_documents (status, updated_at)
            WHERE status = 'processing';
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP INDEX IF EXISTS idx_med_docs_stale_processing;
        ALTER TABLE medical_documents DROP CONSTRAINT IF EXISTS medical_documents_status_check;
        ALTER TABLE medical_documents
            ADD CONSTRAINT medical_documents_status_check
            CHECK (status IN ('uploaded', 'processing', 'needs-review', 'validated', 'failed'));
        """
    )
