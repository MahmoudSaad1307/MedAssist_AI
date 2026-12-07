"""Store the automatic category suggestion of a medical document.

The user's chosen category stays in `category` and is never overwritten. The classifier's suggestion
(see services/medical_records/classification.py) is kept beside it so a doctor can compare the two:

  suggested_category     laboratory | imaging | medication | clinical-history, or NULL when it could not decide
  suggestion_source      rule | ai (an AI suggestion is always shown as uncertain)
  suggestion_confidence  0..1

All three are NULL until the document has been processed. Report text is never stored here.

Revision ID: 0007_document_category_suggestion
Revises: 0006_lab_evidence_immutable
Create Date: 2026-12-06
"""
from __future__ import annotations

from alembic import op

revision = "0007_document_category_suggestion"
down_revision = "0006_lab_evidence_immutable"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        """
        ALTER TABLE medical_documents
            ADD COLUMN IF NOT EXISTS suggested_category TEXT
                CHECK (suggested_category IS NULL
                       OR suggested_category IN ('laboratory', 'imaging', 'medication', 'clinical-history')),
            ADD COLUMN IF NOT EXISTS suggestion_source TEXT
                CHECK (suggestion_source IS NULL OR suggestion_source IN ('rule', 'ai')),
            ADD COLUMN IF NOT EXISTS suggestion_confidence DOUBLE PRECISION
                CHECK (suggestion_confidence IS NULL
                       OR (suggestion_confidence >= 0 AND suggestion_confidence <= 1));
        """
    )


def downgrade() -> None:
    op.execute(
        """
        ALTER TABLE medical_documents
            DROP COLUMN IF EXISTS suggestion_confidence,
            DROP COLUMN IF EXISTS suggestion_source,
            DROP COLUMN IF EXISTS suggested_category;
        """
    )
