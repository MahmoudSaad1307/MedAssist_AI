-- ====================================================================
-- MedAssist Clinic: Migration 007_lab_review.sql
-- Marwan: review safety fixes. Run AFTER 006_lab_pipeline.sql. Safe to re-run.
--
-- 1. A later "flagged" decision now removes the observation an earlier "validated"
--    decision created (the old trigger and view ignored it). This only matters for the
--    DEPRECATED batch review path; the new per-result path (lab_result_review) mirrors
--    into `observations` from the gateway instead.
-- 2. The original extracted evidence can no longer be changed by an UPDATE.
-- ====================================================================

BEGIN;

-- 1a. Trigger function: flagged decisions remove the observation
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
        DELETE FROM observations
        WHERE observation_id = NEW.result_id AND source = 'lab_extraction';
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
        COALESCE(v_res.unit, ''), v_res.ref_min, v_res.ref_max, v_flag, 'lab_extraction',
        NEW.reviewer_id, v_res.observed_at
    )
    ON CONFLICT (observation_id) DO UPDATE SET
        value_num = EXCLUDED.value_num,
        flag = EXCLUDED.flag,
        validated_by = EXCLUDED.validated_by,
        observed_at = EXCLUDED.observed_at;

    RETURN NEW;
END;
$$;

-- 1b. View: only the LATEST decision per result counts (same columns as before)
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
JOIN LATERAL (
    SELECT x.*
    FROM lab_review_decisions x
    WHERE x.result_id = r.result_id
    ORDER BY x.decided_at DESC, x.decision_id DESC
    LIMIT 1
) d ON TRUE
WHERE d.decision = 'validated';

-- 2. Extracted evidence is immutable (review_status, model, prompt_version may still change)
CREATE OR REPLACE FUNCTION lab_extraction_evidence_is_immutable() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.result_id          IS DISTINCT FROM OLD.result_id
    OR NEW.document_id        IS DISTINCT FROM OLD.document_id
    OR NEW.patient_id         IS DISTINCT FROM OLD.patient_id
    OR NEW.test_name          IS DISTINCT FROM OLD.test_name
    OR NEW.extracted_value    IS DISTINCT FROM OLD.extracted_value
    OR NEW.extracted_text     IS DISTINCT FROM OLD.extracted_text
    OR NEW.unit               IS DISTINCT FROM OLD.unit
    OR NEW.ref_min            IS DISTINCT FROM OLD.ref_min
    OR NEW.ref_max            IS DISTINCT FROM OLD.ref_max
    OR NEW.source_excerpt     IS DISTINCT FROM OLD.source_excerpt
    OR NEW.source_page        IS DISTINCT FROM OLD.source_page
    OR NEW.observed_at        IS DISTINCT FROM OLD.observed_at
    OR NEW.canonical_test_key IS DISTINCT FROM OLD.canonical_test_key
    OR NEW.report_date        IS DISTINCT FROM OLD.report_date
    OR NEW.value_text         IS DISTINCT FROM OLD.value_text
    OR NEW.value_number       IS DISTINCT FROM OLD.value_number
    OR NEW.range_low          IS DISTINCT FROM OLD.range_low
    OR NEW.range_high         IS DISTINCT FROM OLD.range_high
    OR NEW.range_text         IS DISTINCT FROM OLD.range_text
    OR NEW.confidence         IS DISTINCT FROM OLD.confidence
    OR NEW.is_uncertain       IS DISTINCT FROM OLD.is_uncertain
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

COMMIT;
