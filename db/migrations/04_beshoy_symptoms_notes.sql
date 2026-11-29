-- Beshoy: Symptoms, clinical notes and the shared doctor approval gate.
-- PROPOSAL for Mahmoud/Karim review; not applied by this contribution.
-- Baseline in THIS checkout: 001_init.sql, 002_python_backend.sql,
-- 003_clinic_platform.sql. The requested 01_schema/03_seed_demo are absent.
-- Fresh Docker databases auto-run *.sql in this directory: review before startup.
BEGIN;

-- No ai_analysis table exists in this baseline. Do not silently reuse a
-- differently shaped table from another team's branch.
CREATE TABLE ai_analysis (
    analysis_id TEXT PRIMARY KEY,
    patient_id TEXT NOT NULL REFERENCES patients(patient_id),
    visit_id TEXT REFERENCES visits(visit_id),
    doctor_id TEXT REFERENCES doctors(doctor_id),
    kind TEXT NOT NULL CHECK (kind IN ('symptom_report', 'clinical_note')),
    language TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    raw_text TEXT NOT NULL,
    result JSONB NOT NULL CHECK (jsonb_typeof(result) = 'object'),
    flagged BOOLEAN NOT NULL DEFAULT FALSE,
    model TEXT,
    prompt_version TEXT,
    review_status TEXT NOT NULL DEFAULT 'pending'
        CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewed_by TEXT REFERENCES doctors(doctor_id),
    reviewed_at TIMESTAMPTZ,
    reject_reason TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    CHECK (kind <> 'clinical_note' OR (visit_id IS NOT NULL AND doctor_id IS NOT NULL)),
    CHECK (
        (review_status = 'pending' AND reviewed_by IS NULL AND reviewed_at IS NULL)
        OR (review_status IN ('approved', 'rejected')
            AND reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)
    )
);

ALTER TABLE visits ADD COLUMN chief_complaint TEXT;
ALTER TABLE visits ADD COLUMN clinical_notes JSONB
    CHECK (clinical_notes IS NULL OR jsonb_typeof(clinical_notes) = 'object');

CREATE INDEX idx_beshoy_analysis_patient ON ai_analysis (patient_id, created_at DESC);
CREATE INDEX idx_beshoy_analysis_pending ON ai_analysis (created_at)
    WHERE review_status = 'pending';

-- Enforce ownership even for visit-less symptom reports linked later.
CREATE FUNCTION beshoy_validate_analysis() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    v_patient TEXT;
    v_doctor TEXT;
BEGIN
    IF NEW.visit_id IS NOT NULL THEN
        SELECT patient_id, doctor_id INTO v_patient, v_doctor
        FROM visits WHERE visit_id = NEW.visit_id FOR SHARE;
        IF NOT FOUND OR v_patient <> NEW.patient_id
           OR (NEW.doctor_id IS NOT NULL AND NEW.doctor_id <> v_doctor) THEN
            RAISE EXCEPTION 'Invalid analysis ownership' USING ERRCODE = '23514';
        END IF;
    END IF;
    RETURN NEW;
END;
$$;
CREATE TRIGGER beshoy_analysis_ownership
    BEFORE INSERT OR UPDATE ON ai_analysis
    FOR EACH ROW EXECUTE FUNCTION beshoy_validate_analysis();

-- approvals.entity_type is unrestricted TEXT in 001_init.sql; it already
-- accepts both new kinds. Preserve all existing kinds and the unique index
-- from 002_python_backend.sql rather than replacing teammates' constraints.
-- No apply_review() exists in this checkout. This trigger integrates with
-- S4's existing INSERT, in the same transaction, without changing gateway code.
CREATE FUNCTION apply_review() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    a ai_analysis%ROWTYPE;
    v_result JSONB;
    v_key TEXT;
    v_patient TEXT;
    v_doctor TEXT;
BEGIN
    IF NEW.entity_type NOT IN ('symptom_report', 'clinical_note') THEN
        RETURN NEW;
    END IF;
    IF TG_OP = 'UPDATE' THEN
        IF OLD.review_status <> 'pending'
           OR NEW.entity_type IS DISTINCT FROM OLD.entity_type
           OR NEW.entity_id IS DISTINCT FROM OLD.entity_id THEN
            RAISE EXCEPTION 'Already reviewed or invalid review target' USING ERRCODE = '23514';
        END IF;
    END IF;
    IF NEW.review_status = 'pending' THEN
        RETURN NEW;
    END IF;

    SELECT * INTO a FROM ai_analysis
    WHERE analysis_id = NEW.entity_id AND kind = NEW.entity_type FOR UPDATE;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'Review target not found' USING ERRCODE = '23503';
    END IF;
    IF a.review_status <> 'pending' THEN
        RAISE EXCEPTION 'Already reviewed' USING ERRCODE = '23505';
    END IF;
    IF NEW.reviewer_id IS NULL OR NOT EXISTS (
        SELECT 1 FROM doctors WHERE doctor_id = NEW.reviewer_id
    ) THEN
        RAISE EXCEPTION 'Invalid doctor reviewer' USING ERRCODE = '23503';
    END IF;
    IF NEW.review_status = 'rejected' AND NULLIF(BTRIM(NEW.reason), '') IS NULL THEN
        RAISE EXCEPTION 'Rejection reason is required' USING ERRCODE = '23514';
    END IF;

    v_result := a.result;
    IF NEW.review_status = 'approved' THEN
        IF NEW.edited_fields IS NOT NULL THEN
            IF jsonb_typeof(NEW.edited_fields) <> 'object' THEN
                RAISE EXCEPTION 'Invalid review fields' USING ERRCODE = '23514';
            END IF;
            -- Edits are a shallow patch of result only, never IDs/status/raw text.
            v_result := v_result || NEW.edited_fields;
        END IF;
        IF a.kind = 'clinical_note' THEN
            IF (v_result - ARRAY['complaint','history','vitals','assessment','plan']) <> '{}'::jsonb THEN
                RAISE EXCEPTION 'Invalid note fields' USING ERRCODE = '23514';
            END IF;
            FOREACH v_key IN ARRAY ARRAY['complaint','history','vitals','assessment','plan'] LOOP
                IF jsonb_typeof(v_result -> v_key) IS DISTINCT FROM 'string'
                   OR NULLIF(BTRIM(v_result ->> v_key), '') IS NULL THEN
                    RAISE EXCEPTION 'Incomplete clinical note' USING ERRCODE = '23514';
                END IF;
            END LOOP;
            SELECT patient_id, doctor_id INTO v_patient, v_doctor
            FROM visits WHERE visit_id = a.visit_id FOR UPDATE;
            IF NOT FOUND OR v_patient <> a.patient_id OR v_doctor <> NEW.reviewer_id THEN
                RAISE EXCEPTION 'Invalid visit reviewer' USING ERRCODE = '23514';
            END IF;
            -- Only an approved doctor-reviewed clinical note reaches visits.
            -- Existing summary approval fields describe a different artifact.
            UPDATE visits SET chief_complaint = v_result ->> 'complaint',
                              clinical_notes = v_result
            WHERE visit_id = a.visit_id;
        ELSE
            IF jsonb_typeof(v_result -> 'confirmed_symptoms') IS DISTINCT FROM 'array'
               OR (v_result - 'confirmed_symptoms') <> '{}'::jsonb THEN
                RAISE EXCEPTION 'Invalid symptom report' USING ERRCODE = '23514';
            END IF;
            -- Symptom reports remain separate records; no visit overwrite.
        END IF;
    END IF;

    NEW.reviewed_at := NOW();
    UPDATE ai_analysis SET result = v_result,
        review_status = NEW.review_status, reviewed_by = NEW.reviewer_id,
        reviewed_at = NEW.reviewed_at,
        reject_reason = CASE WHEN NEW.review_status = 'rejected' THEN NEW.reason ELSE NULL END
    WHERE analysis_id = a.analysis_id;
    RETURN NEW;
END;
$$;

CREATE TRIGGER beshoy_apply_review
    BEFORE INSERT OR UPDATE ON approvals
    FOR EACH ROW EXECUTE FUNCTION apply_review();

COMMENT ON TABLE ai_analysis IS
    'Internal AI drafts. Patient reads must filter review_status=approved. No audio bytes/URLs stored.';
COMMENT ON COLUMN ai_analysis.result IS
    'symptom_report: {confirmed_symptoms:[...]}; clinical_note: {complaint,history,vitals,assessment,plan}. Raw source and language stored separately.';
COMMENT ON COLUMN visits.clinical_notes IS
    'Doctor-approved structured note only; pending drafts live in ai_analysis.';

COMMIT;
