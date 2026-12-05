-- ====================================================================
-- MedAssist Clinic: Migration 006_lab_pipeline.sql
-- Marwan: Python lab pipeline (document processing + extraction read).
--
-- ADDITIVE ONLY. Alters the tables created by 005_marwan_medical_records.sql.
-- Safe to re-run (IF NOT EXISTS everywhere). Synthetic data only.
--
-- NOT changed here (planned for the review step, F5):
--   * lab_review_decisions / lab_validated_observations / the
--     sync_lab_decision_to_observations trigger. The known bug where a later
--     "flagged" decision does not remove an earlier validated observation is
--     fixed together with the review endpoint, not in this migration.
-- ====================================================================

BEGIN;

-- 1. medical_documents: processing progress and result
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS page_count      integer
    CHECK (page_count IS NULL OR page_count > 0);
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS error_message   text;
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS processing_step text NOT NULL DEFAULT 'queued';
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS report_date     date;

CREATE INDEX IF NOT EXISTS idx_med_docs_status ON medical_documents (status, processing_step);

-- 2. medical_document_text: one row per page
CREATE UNIQUE INDEX IF NOT EXISTS ux_med_doc_text_page
    ON medical_document_text (document_id, page_number);

-- 3. lab_extraction_results: fields the review rules need
--    (uncertain extractions may have no unit, so unit becomes nullable)
ALTER TABLE lab_extraction_results ALTER COLUMN unit DROP NOT NULL;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS canonical_test_key text;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS report_date        date;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS value_text         text;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS value_number       double precision;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_low          double precision;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_high         double precision;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS range_text         text;
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS confidence         double precision
    CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1);
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS is_uncertain       boolean NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS idx_lab_ext_patient_test_date
    ON lab_extraction_results (patient_id, canonical_test_key, report_date);

-- 4. lab_result_review: current review state PER RESULT, with a version for
--    stale-write detection. Written by the review endpoint (F5, next step).
--    A result with no row here is "pending", version 1.
CREATE TABLE IF NOT EXISTS lab_result_review (
    result_id              TEXT PRIMARY KEY REFERENCES lab_extraction_results(result_id) ON DELETE CASCADE,
    status                 TEXT NOT NULL DEFAULT 'pending'
                           CHECK (status IN ('pending', 'verified', 'corrected', 'flagged')),
    verified_value_number  DOUBLE PRECISION,
    verified_unit          TEXT,
    verified_low           DOUBLE PRECISION,
    verified_high          DOUBLE PRECISION,
    flag_reason            TEXT,
    acknowledged_uncertain BOOLEAN NOT NULL DEFAULT false,
    reviewed_by            TEXT,
    reviewed_at            TIMESTAMPTZ,
    version                INTEGER NOT NULL DEFAULT 1 CHECK (version > 0),
    CHECK (status <> 'flagged' OR verified_value_number IS NULL)
);

COMMIT;
