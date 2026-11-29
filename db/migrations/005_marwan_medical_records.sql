-- ====================================================================
-- MedAssist Clinic: Migration 005_marwan_medical_records.sql
-- Marwan's Files & Lab Results schema + validated sync to observations
-- ====================================================================

-- 1. MEDICAL DOCUMENTS (uploaded files metadata)
CREATE TABLE IF NOT EXISTS medical_documents (
    document_id     TEXT PRIMARY KEY,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    file_name       TEXT NOT NULL,
    category        TEXT NOT NULL CHECK (category IN ('laboratory', 'imaging', 'medication', 'clinical-history')),
    mime_type       TEXT NOT NULL,
    file_size_bytes BIGINT NOT NULL DEFAULT 0,
    object_path     TEXT NOT NULL,
    storage_url     TEXT NOT NULL,
    file_url        TEXT NOT NULL,
    status          TEXT NOT NULL DEFAULT 'uploaded'
                    CHECK (status IN ('uploaded', 'processing', 'needs-review', 'validated', 'failed')),
    uploaded_by     TEXT,
    uploaded_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. EXTRACTED DOCUMENT TEXT (PDF / OCR raw text & pages)
CREATE TABLE IF NOT EXISTS medical_document_text (
    text_id         TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    page_number     INTEGER NOT NULL DEFAULT 1,
    extracted_text  TEXT NOT NULL,
    ocr_engine      TEXT,
    confidence      NUMERIC(4,3),
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. LAB EXTRACTION RESULTS (AI/OCR candidates awaiting doctor verification)
CREATE TABLE IF NOT EXISTS lab_extraction_results (
    result_id       TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    test_name       TEXT NOT NULL,
    extracted_value NUMERIC(10,3),
    extracted_text  TEXT,
    unit            TEXT NOT NULL,
    ref_min         NUMERIC(10,3),
    ref_max         NUMERIC(10,3),
    source_excerpt  TEXT NOT NULL,
    source_page     INTEGER NOT NULL DEFAULT 1,
    observed_at     TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    review_status   TEXT NOT NULL DEFAULT 'pending-review'
                    CHECK (review_status IN ('pending-review', 'validated', 'flagged')),
    model           TEXT,
    prompt_version  TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. LAB REVIEW STATE (per-document review progress)
CREATE TABLE IF NOT EXISTS lab_review_state (
    document_id     TEXT PRIMARY KEY REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    total_items     INTEGER NOT NULL DEFAULT 0,
    validated_items INTEGER NOT NULL DEFAULT 0,
    flagged_items   INTEGER NOT NULL DEFAULT 0,
    state           TEXT NOT NULL DEFAULT 'pending-review'
                    CHECK (state IN ('pending-review', 'in-review', 'completed')),
    updated_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. LAB REVIEW DECISIONS (immutable doctor verification log)
CREATE TABLE IF NOT EXISTS lab_review_decisions (
    decision_id     TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    result_id       TEXT NOT NULL REFERENCES lab_extraction_results(result_id) ON DELETE CASCADE,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    decision        TEXT NOT NULL CHECK (decision IN ('validated', 'flagged')),
    verified_value  NUMERIC(10,3),
    reason          TEXT,
    reviewer_id     TEXT NOT NULL,
    decided_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. LAB EXPLANATION DRAFTS (patient-facing visual/text explanation awaiting approval)
CREATE TABLE IF NOT EXISTS lab_explanation_drafts (
    explanation_id  TEXT PRIMARY KEY,
    document_id     TEXT NOT NULL REFERENCES medical_documents(document_id) ON DELETE CASCADE,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    summary_text    TEXT NOT NULL,
    citations       JSONB NOT NULL DEFAULT '[]'::jsonb,
    approval_status TEXT NOT NULL DEFAULT 'draft'
                    CHECK (approval_status IN ('draft', 'approved', 'rejected')),
    reviewed_by     TEXT,
    reviewed_at     TIMESTAMPTZ,
    model           TEXT,
    prompt_version  TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. VALIDATED LAB OBSERVATIONS VIEW
CREATE OR REPLACE VIEW lab_validated_observations AS
SELECT
    r.result_id AS observation_id,
    r.patient_id,
    r.document_id,
    r.test_name,
    COALESCE(d.verified_value, r.extracted_value) AS value_num,
    r.unit,
    r.ref_min,
    r.ref_max,
    CASE
        WHEN r.ref_min IS NOT NULL AND COALESCE(d.verified_value, r.extracted_value) < r.ref_min THEN 'low'
        WHEN r.ref_max IS NOT NULL AND COALESCE(d.verified_value, r.extracted_value) > r.ref_max THEN 'high'
        ELSE 'normal'
    END AS flag,
    d.reviewer_id AS validated_by,
    r.observed_at,
    d.decided_at
FROM lab_extraction_results r
JOIN lab_review_decisions d ON d.result_id = r.result_id
WHERE d.decision = 'validated';

-- 8. BRIDGE TRIGGER: Sync doctor-validated lab decisions into shared `observations` table
CREATE OR REPLACE FUNCTION sync_lab_decision_to_observations() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    v_res lab_extraction_results%ROWTYPE;
    v_val NUMERIC(10,3);
    v_flag TEXT;
BEGIN
    UPDATE lab_extraction_results
    SET review_status = NEW.decision
    WHERE result_id = NEW.result_id;

    IF NEW.decision <> 'validated' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO v_res FROM lab_extraction_results WHERE result_id = NEW.result_id;
    IF NOT FOUND THEN
        RETURN NEW;
    END IF;

    v_val := COALESCE(NEW.verified_value, v_res.extracted_value);
    IF v_res.ref_min IS NOT NULL AND v_val < v_res.ref_min THEN
        v_flag := 'low';
    ELSIF v_res.ref_max IS NOT NULL AND v_val > v_res.ref_max THEN
        v_flag := 'high';
    ELSE
        v_flag := 'normal';
    END IF;

    INSERT INTO observations (
        observation_id, patient_id, test_name, value_num, value_text,
        unit, ref_min, ref_max, flag, source, validated_by, observed_at
    )
    VALUES (
        NEW.result_id, NEW.patient_id, v_res.test_name, v_val, v_res.extracted_text,
        v_res.unit, v_res.ref_min, v_res.ref_max, v_flag, 'lab_extraction', NEW.reviewer_id, v_res.observed_at
    )
    ON CONFLICT (observation_id) DO UPDATE SET
        value_num = EXCLUDED.value_num,
        flag = EXCLUDED.flag,
        validated_by = EXCLUDED.validated_by,
        observed_at = EXCLUDED.observed_at;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_lab_decision_to_observations ON lab_review_decisions;
CREATE TRIGGER trg_sync_lab_decision_to_observations
    AFTER INSERT ON lab_review_decisions
    FOR EACH ROW EXECUTE FUNCTION sync_lab_decision_to_observations();

CREATE INDEX IF NOT EXISTS idx_med_docs_patient ON medical_documents (patient_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_lab_ext_doc ON lab_extraction_results (document_id, review_status);
CREATE INDEX IF NOT EXISTS idx_lab_dec_patient ON lab_review_decisions (patient_id, decided_at DESC);
