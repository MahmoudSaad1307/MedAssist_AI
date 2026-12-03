SET TIME ZONE 'Africa/Cairo';

-- 1. Let the approvals log accept lab explanations
ALTER TABLE approvals DROP CONSTRAINT IF EXISTS approvals_entity_type_check;
ALTER TABLE approvals ADD CONSTRAINT approvals_entity_type_check
  CHECK (entity_type IN ('education_content', 'followup_summary', 'lab_explanation'));

-- 2. One explanation per lab report. A correction creates a NEW pending row.
CREATE SEQUENCE IF NOT EXISTS labx_seq;

CREATE TABLE IF NOT EXISTS lab_explanations (
  explanation_id  text PRIMARY KEY DEFAULT gen_id('labx', 'labx_seq', 4),
  patient_id      text NOT NULL REFERENCES patients(patient_id),
  document_id     text NOT NULL REFERENCES documents(document_id),
  summary_text    text NOT NULL,
  sections        jsonb NOT NULL DEFAULT '[]'::jsonb,   -- [{"observation_id":"obs_00012","text":"..."}]
  observation_ids text[] NOT NULL DEFAULT '{}',         -- the values it used (read-only for doctors)
  review_status   text NOT NULL DEFAULT 'pending'
                  CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by     text REFERENCES doctors(doctor_id),
  reviewed_at     timestamptz,
  review_reason   text,
  model           text,
  prompt_version  text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (review_status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS idx_labx_document ON lab_explanations (document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_labx_patient  ON lab_explanations (patient_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_upd_labx ON lab_explanations;
CREATE TRIGGER trg_upd_labx BEFORE UPDATE ON lab_explanations
  FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- 3. The review function for S4 (same error messages as apply_review)
--    edited_fields keys allowed: "summary" and "test:<observation_id>" (text values only).
--    Sources and values are never editable here.
CREATE OR REPLACE FUNCTION apply_lab_review(
  p_entity_id     text,
  p_decision      text,
  p_reviewer_id   text,
  p_edited_fields jsonb DEFAULT NULL,
  p_reason        text  DEFAULT NULL
) RETURNS TABLE (entity_type text, entity_id text, review_status text, reviewed_by text, reviewed_at timestamptz)
LANGUAGE plpgsql AS $$
DECLARE
  v_status   text;
  v_new      text;
  v_now      timestamptz := now();
  v_patient  text;
  v_sections jsonb;
  v_obs      text[];
BEGIN
  IF p_decision NOT IN ('approve','edit','reject')
     OR p_entity_id IS NULL OR p_reviewer_id IS NULL
     OR (p_decision = 'reject' AND (p_reason IS NULL OR btrim(p_reason) = ''))
     OR (p_decision = 'edit' AND (p_edited_fields IS NULL OR jsonb_typeof(p_edited_fields) <> 'object'
                                  OR p_edited_fields = '{}'::jsonb))
     OR (p_decision <> 'edit' AND p_edited_fields IS NOT NULL AND p_edited_fields <> 'null'::jsonb)
     OR NOT EXISTS (SELECT 1 FROM doctors d WHERE d.doctor_id = p_reviewer_id AND d.is_active)
  THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  v_new := CASE WHEN p_decision = 'reject' THEN 'rejected' ELSE 'approved' END;

  SELECT e.review_status, e.patient_id, e.sections, e.observation_ids
    INTO v_status, v_patient, v_sections, v_obs
    FROM lab_explanations e
   WHERE e.explanation_id = p_entity_id
     FOR UPDATE;

  IF NOT FOUND THEN RAISE EXCEPTION 'ENTITY_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF v_status <> 'pending' THEN RAISE EXCEPTION 'ALREADY_REVIEWED' USING ERRCODE = 'P0001'; END IF;

  -- an explanation that cites no values must never reach patients
  IF v_new = 'approved' AND (v_obs IS NULL OR cardinality(v_obs) = 0) THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  -- edits: only "summary" and "test:<id>" of a test that is in this explanation; text only, not empty
  IF p_decision = 'edit' AND EXISTS (
       SELECT 1 FROM jsonb_each(p_edited_fields) AS kv(key, value)
        WHERE jsonb_typeof(kv.value) <> 'string'
           OR btrim(kv.value #>> '{}') = ''
           OR (kv.key <> 'summary' AND NOT EXISTS (
                 SELECT 1 FROM jsonb_array_elements(v_sections) AS s(elem)
                  WHERE 'test:' || (s.elem->>'observation_id') = kv.key)))
  THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  UPDATE lab_explanations e SET
      summary_text = COALESCE(p_edited_fields->>'summary', e.summary_text),
      sections = CASE WHEN p_decision = 'edit' THEN (
          SELECT COALESCE(jsonb_agg(
                   CASE WHEN p_edited_fields ? ('test:' || (s.elem->>'observation_id'))
                        THEN jsonb_set(s.elem, '{text}', p_edited_fields->('test:' || (s.elem->>'observation_id')))
                        ELSE s.elem END
                   ORDER BY s.ord), '[]'::jsonb)
            FROM jsonb_array_elements(e.sections) WITH ORDINALITY AS s(elem, ord))
        ELSE e.sections END,
      review_status = v_new, reviewed_by = p_reviewer_id, reviewed_at = v_now,
      review_reason = CASE WHEN v_new = 'rejected' THEN p_reason END
    WHERE e.explanation_id = p_entity_id;

  INSERT INTO approvals (entity_type, entity_id, decision, reviewer_id, edited_fields, reason, review_status, reviewed_at)
  VALUES ('lab_explanation', p_entity_id, p_decision, p_reviewer_id,
          CASE WHEN p_decision = 'edit' THEN p_edited_fields END,
          CASE WHEN p_decision = 'reject' THEN p_reason END,
          v_new, v_now);

  PERFORM log_audit(p_reviewer_id, 'review_' || p_decision, 'approvals', 'lab_explanation', p_entity_id,
                    NULL, NULL, v_patient);

  RETURN QUERY SELECT 'lab_explanation'::text, p_entity_id, v_new, p_reviewer_id, v_now;
END $$;