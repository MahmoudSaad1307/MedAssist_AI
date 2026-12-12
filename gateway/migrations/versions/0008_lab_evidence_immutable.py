"""Restore the read-only guard on extracted lab evidence.

The original extracted value, unit, range, source excerpt, page and confidence are the evidence a doctor
checks a verification against. Review decisions live in lab_result_review; the extraction row itself must never
be rewritten. The old SQL migration 007 added this trigger, but the Alembic baseline (0001) did not carry it
over, so the database no longer enforced it. Only review_status, model and prompt_version may still change.

Retry deletes and re-inserts rows (DELETE is not blocked), so reprocessing a failed document still works.

Revision ID: 0008_lab_evidence_immutable
Revises: 0007_daily_briefing_improvements
Create Date: 2026-12-06
"""
from __future__ import annotations

from alembic import op

revision = "0008_lab_evidence_immutable"
down_revision = "0007_daily_briefing_improvements"
branch_labels = None
depends_on = None

# Every column that makes up the extracted evidence. Keep in sync with the test that reads this tuple.
PROTECTED_COLUMNS = (
    "result_id",
    "document_id",
    "patient_id",
    "test_name",
    "extracted_value",
    "extracted_text",
    "unit",
    "ref_min",
    "ref_max",
    "source_excerpt",
    "source_page",
    "observed_at",
    "canonical_test_key",
    "report_date",
    "value_text",
    "value_number",
    "range_low",
    "range_high",
    "range_text",
    "confidence",
    "is_uncertain",
)


def _changed_condition() -> str:
    return "\n    OR ".join(f"NEW.{col} IS DISTINCT FROM OLD.{col}" for col in PROTECTED_COLUMNS)


def upgrade() -> None:
    op.execute(
        f"""
        CREATE OR REPLACE FUNCTION lab_extraction_evidence_is_immutable() RETURNS TRIGGER
        LANGUAGE plpgsql AS $$
        BEGIN
            IF {_changed_condition()}
            THEN
                RAISE EXCEPTION 'Extracted lab evidence is immutable; record a review decision instead';
            END IF;
            RETURN NEW;
        END;
        $$;

        DROP TRIGGER IF EXISTS trg_lab_extraction_evidence_immutable ON lab_extraction_results;
        CREATE TRIGGER trg_lab_extraction_evidence_immutable
            BEFORE UPDATE ON lab_extraction_results
            FOR EACH ROW EXECUTE FUNCTION lab_extraction_evidence_is_immutable();
        """
    )


def downgrade() -> None:
    op.execute(
        """
        DROP TRIGGER IF EXISTS trg_lab_extraction_evidence_immutable ON lab_extraction_results;
        DROP FUNCTION IF EXISTS lab_extraction_evidence_is_immutable();
        """
    )
