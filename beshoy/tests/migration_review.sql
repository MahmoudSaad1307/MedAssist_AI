-- Run AFTER 001, 002, 003 and 04 in a disposable PostgreSQL database.
-- psql -v ON_ERROR_STOP=1 -f beshoy/tests/migration_review.sql
-- Synthetic records only. All test changes are rolled back.
BEGIN;
DO $$
DECLARE
    original_note JSONB;
    note JSONB := '{"complaint":"Synthetic complaint","history":"Synthetic history","vitals":"not available in the provided record","assessment":"Doctor-provided assessment","plan":"Doctor-provided plan"}';
BEGIN
    SELECT clinical_notes INTO original_note FROM visits WHERE visit_id = 'visit_0042';
    IF NOT FOUND THEN RAISE EXCEPTION 'Missing synthetic seed visit'; END IF;

    INSERT INTO ai_analysis (analysis_id, patient_id, visit_id, doctor_id, kind, language, raw_text, result)
    VALUES ('ana_beshoy_test_note', 'pat_001', 'visit_0042', 'doc_003', 'clinical_note', 'en', 'Synthetic doctor dictation', note);
    IF (SELECT clinical_notes FROM visits WHERE visit_id = 'visit_0042') IS DISTINCT FROM original_note THEN
        RAISE EXCEPTION 'Draft changed visit';
    END IF;

    BEGIN
        INSERT INTO ai_analysis (analysis_id, patient_id, visit_id, kind, language, raw_text, result)
        VALUES ('ana_beshoy_wrong_patient', 'pat_002', 'visit_0042', 'symptom_report', 'ar', 'نص تجريبي', '{"confirmed_symptoms":[]}');
        RAISE EXCEPTION 'Cross-patient visit accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;

    BEGIN
        INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id, edited_fields)
        VALUES ('app_beshoy_bad_edit', 'clinical_note', 'ana_beshoy_test_note', 'approved', 'doc_003', '{"assessment":null}');
        RAISE EXCEPTION 'Invalid edited note accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    IF (SELECT review_status FROM ai_analysis WHERE analysis_id = 'ana_beshoy_test_note') <> 'pending' THEN
        RAISE EXCEPTION 'Failed review changed draft';
    END IF;

    INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id, edited_fields)
    VALUES ('app_beshoy_note', 'clinical_note', 'ana_beshoy_test_note', 'approved', 'doc_003', '{"complaint":"Doctor corrected complaint"}');
    IF (SELECT chief_complaint FROM visits WHERE visit_id = 'visit_0042') <> 'Doctor corrected complaint'
       OR (SELECT review_status FROM ai_analysis WHERE analysis_id = 'ana_beshoy_test_note') <> 'approved' THEN
        RAISE EXCEPTION 'Approved edit was not applied';
    END IF;

    BEGIN
        INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id)
        VALUES ('app_beshoy_duplicate', 'clinical_note', 'ana_beshoy_test_note', 'approved', 'doc_003');
        RAISE EXCEPTION 'Duplicate review accepted';
    EXCEPTION WHEN unique_violation THEN NULL;
    END;

    INSERT INTO ai_analysis (analysis_id, patient_id, kind, language, raw_text, result)
    VALUES ('ana_beshoy_test_symptoms', 'pat_001', 'symptom_report', 'ar', 'وصف أعراض تجريبي', '{"confirmed_symptoms":[]}');
    BEGIN
        INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id)
        VALUES ('app_beshoy_bad_rejection', 'symptom_report', 'ana_beshoy_test_symptoms', 'rejected', 'doc_003');
        RAISE EXCEPTION 'Rejection without reason accepted';
    EXCEPTION WHEN check_violation THEN NULL;
    END;
    INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id, reason)
    VALUES ('app_beshoy_reject', 'symptom_report', 'ana_beshoy_test_symptoms', 'rejected', 'doc_003', 'Synthetic review reason');
    IF (SELECT reject_reason FROM ai_analysis WHERE analysis_id = 'ana_beshoy_test_symptoms') <> 'Synthetic review reason' THEN
        RAISE EXCEPTION 'Rejection not recorded';
    END IF;

    -- Existing entity kinds continue through the same approvals table.
    INSERT INTO approvals (approval_id, entity_type, entity_id, review_status, reviewer_id)
    VALUES ('app_beshoy_legacy', 'education_content', 'edu_beshoy_synthetic', 'approved', 'doc_003');
END;
$$;
ROLLBACK;
