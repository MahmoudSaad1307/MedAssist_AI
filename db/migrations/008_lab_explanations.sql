-- ====================================================================
-- MedAssist Clinic: Migration 008_lab_explanations.sql
-- Marwan: patient-facing lab explanation drafts (F6). Run AFTER 007_lab_review.sql. Safe to re-run.
--
-- A draft is generated only from doctor-verified observations and retrieved knowledge passages.
-- It stays 'pending' until a doctor approves, edits-and-approves or rejects it. The decision is also
-- recorded in the shared `approvals` table (entity_type = 'lab_explanation'). Patients can read
-- only 'approved' drafts whose observation_fingerprint still matches the current verified values.
-- ====================================================================

BEGIN;

-- Migration 005 already created a table with this name but a DIFFERENT shape (summary_text, citations,
-- approval_status). CREATE TABLE IF NOT EXISTS would silently keep that old table and the gateway would
-- fail at runtime (column "text" does not exist). Nothing ever wrote to the old table, so an EMPTY legacy
-- table is dropped; a legacy table that holds rows stops the migration so nothing is lost silently.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = current_schema()
          AND table_name = 'lab_explanation_drafts'
          AND column_name = 'summary_text'
    ) THEN
        IF EXISTS (SELECT 1 FROM lab_explanation_drafts) THEN
            RAISE EXCEPTION 'Legacy lab_explanation_drafts (from 005) contains rows. Review them, then rename or drop the table by hand and re-run 008.';
        END IF;
        DROP TABLE lab_explanation_drafts;
    END IF;
END
$$;

CREATE TABLE IF NOT EXISTS lab_explanation_drafts (
    explanation_id          TEXT PRIMARY KEY,
    patient_id              TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    document_id             TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    language                TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    text                    TEXT NOT NULL,
    sources                 JSONB NOT NULL DEFAULT '[]'::jsonb,
    review_status           TEXT NOT NULL DEFAULT 'pending'
                            CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewed_by             TEXT,
    reviewed_at             TIMESTAMPTZ,
    review_reason           TEXT,
    observation_fingerprint TEXT NOT NULL,
    model                   TEXT,
    prompt_version          TEXT,
    created_by              TEXT NOT NULL,
    created_at              TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (review_status = 'pending' OR reviewed_by IS NOT NULL),
    CHECK (jsonb_array_length(sources) >= 1)
);

CREATE INDEX IF NOT EXISTS idx_lab_explanation_lookup
    ON lab_explanation_drafts (patient_id, document_id, language, created_at DESC);

COMMIT;
