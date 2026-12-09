"""Add app_flags table for /internal console feature flags.

Revision ID: 0005_internal_console_flags
Revises: 0004_uploads_and_worker_state
Create Date: 2026-12-05
"""
from __future__ import annotations

from alembic import op

revision = "0005_internal_console_flags"
down_revision = "0004_uploads_and_worker_state"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS app_flags (
            key         TEXT PRIMARY KEY,
            value_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
            updated_by  TEXT,
            updated_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
        """
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS app_flags;")
