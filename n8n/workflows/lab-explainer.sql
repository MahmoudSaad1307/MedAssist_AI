-- UNTESTED: PostgreSQL schema proposal; apply only after Person 1 confirms existing tables.
BEGIN;
CREATE TABLE IF NOT EXISTS medical_documents (
  document_id text PRIMARY KEY,
  patient_id text NOT NULL,
  file_name text NOT NULL,
  size_bytes bigint NOT NULL CHECK (size_bytes >= 0),
  category text NOT NULL CHECK (category IN ('laboratory','imaging','medication','clinical_history')),
  user_selected_category text NULL,
  classified_category text NULL CHECK (classified_category IS NULL OR classified_category IN ('laboratory','imaging','medication','clinical_history')),
  status text NOT NULL CHECK (status IN ('uploaded','processing','needs_review','validated','failed')),
  uploaded_at timestamptz NOT NULL DEFAULT now(),
  page_count integer NULL CHECK (page_count IS NULL OR page_count > 0),
  error_message text NULL,
  processing_step text NOT NULL DEFAULT 'queued',
  report_date date NULL,
  idempotency_key text UNIQUE,
  source_file_url text,
  uploaded_by text
);
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS processing_step text NOT NULL DEFAULT 'queued';
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS error_message text;
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS report_date date;
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS idempotency_key text;
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS source_file_url text;
ALTER TABLE medical_documents ADD COLUMN IF NOT EXISTS uploaded_by text;
CREATE UNIQUE INDEX IF NOT EXISTS idx_medical_documents_idempotency_unique ON medical_documents(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_medical_documents_patient_uploaded ON medical_documents(patient_id, uploaded_at DESC);
CREATE INDEX IF NOT EXISTS idx_medical_documents_status ON medical_documents(status, processing_step);
CREATE INDEX IF NOT EXISTS idx_medical_documents_idempotency ON medical_documents(idempotency_key);

CREATE TABLE IF NOT EXISTS medical_document_text (
  document_id text PRIMARY KEY REFERENCES medical_documents(document_id) ON DELETE RESTRICT,
  extracted_text text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION prevent_extracted_text_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Extracted source text is immutable';
END $$;
DROP TRIGGER IF EXISTS trg_immutable_document_text ON medical_document_text;
CREATE TRIGGER trg_immutable_document_text BEFORE UPDATE OR DELETE ON medical_document_text
FOR EACH ROW EXECUTE FUNCTION prevent_extracted_text_mutation();

CREATE TABLE IF NOT EXISTS lab_extraction_results (
  result_id text PRIMARY KEY,
  document_id text NOT NULL REFERENCES medical_documents(document_id) ON DELETE RESTRICT,
  patient_id text NOT NULL,
  test_name text NOT NULL,
  canonical_test_key text NULL,
  report_date date NULL,
  value_text text NOT NULL,
  value_number double precision NULL,
  unit text NULL,
  range_low double precision NULL,
  range_high double precision NULL,
  range_text text NULL,
  source_page integer NOT NULL CHECK (source_page > 0),
  source_excerpt text NOT NULL,
  confidence double precision NULL CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),
  is_uncertain boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lab_extraction_results ADD COLUMN IF NOT EXISTS report_date date;

CREATE INDEX IF NOT EXISTS idx_lab_results_document ON lab_extraction_results(document_id);
CREATE INDEX IF NOT EXISTS idx_lab_results_report_date ON lab_extraction_results(report_date);
CREATE INDEX IF NOT EXISTS idx_lab_results_patient_test_date ON lab_extraction_results(patient_id, canonical_test_key, report_date);

CREATE OR REPLACE FUNCTION prevent_lab_evidence_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.result_id IS DISTINCT FROM OLD.result_id OR NEW.document_id IS DISTINCT FROM OLD.document_id OR
     NEW.patient_id IS DISTINCT FROM OLD.patient_id OR NEW.test_name IS DISTINCT FROM OLD.test_name OR
     NEW.canonical_test_key IS DISTINCT FROM OLD.canonical_test_key OR NEW.report_date IS DISTINCT FROM OLD.report_date OR
     NEW.value_text IS DISTINCT FROM OLD.value_text OR NEW.value_number IS DISTINCT FROM OLD.value_number OR
     NEW.unit IS DISTINCT FROM OLD.unit OR NEW.range_low IS DISTINCT FROM OLD.range_low OR
     NEW.range_high IS DISTINCT FROM OLD.range_high OR NEW.range_text IS DISTINCT FROM OLD.range_text OR
     NEW.source_page IS DISTINCT FROM OLD.source_page OR NEW.source_excerpt IS DISTINCT FROM OLD.source_excerpt OR
     NEW.confidence IS DISTINCT FROM OLD.confidence OR NEW.is_uncertain IS DISTINCT FROM OLD.is_uncertain THEN
    RAISE EXCEPTION 'Immutable extraction evidence cannot be changed';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trg_immutable_lab_evidence ON lab_extraction_results;
CREATE TRIGGER trg_immutable_lab_evidence BEFORE UPDATE ON lab_extraction_results
FOR EACH ROW EXECUTE FUNCTION prevent_lab_evidence_mutation();

CREATE TABLE IF NOT EXISTS lab_review_state (
  result_id text PRIMARY KEY REFERENCES lab_extraction_results(result_id) ON DELETE RESTRICT,
  status text NOT NULL CHECK (status IN ('pending','verified','corrected','flagged')),
  verified_value_number double precision NULL,
  verified_unit text NULL,
  verified_low double precision NULL,
  verified_high double precision NULL,
  flag_reason text NULL,
  acknowledged_uncertain boolean NOT NULL DEFAULT false,
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK (status <> 'flagged' OR verified_value_number IS NULL)
);

CREATE TABLE IF NOT EXISTS lab_review_decisions (
  decision_id text PRIMARY KEY,
  result_id text NOT NULL REFERENCES lab_extraction_results(result_id) ON DELETE RESTRICT,
  reviewer_id text NOT NULL,
  decision text NOT NULL CHECK (decision IN ('verify','correct','flag')),
  reason text NULL,
  previous_version integer NOT NULL,
  new_version integer NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
  -- Deliberately no clinical values in audit/history records.
);
CREATE INDEX IF NOT EXISTS idx_review_decisions_result ON lab_review_decisions(result_id, created_at DESC);
CREATE OR REPLACE FUNCTION prevent_review_decision_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Review decision history is append-only';
END $$;
DROP TRIGGER IF EXISTS trg_append_only_review_decisions ON lab_review_decisions;
CREATE TRIGGER trg_append_only_review_decisions BEFORE UPDATE OR DELETE ON lab_review_decisions
FOR EACH ROW EXECUTE FUNCTION prevent_review_decision_mutation();

CREATE OR REPLACE VIEW lab_validated_observations AS
SELECT 'obs_' || e.result_id AS observation_id, e.patient_id, e.document_id, e.result_id,
       e.canonical_test_key, e.test_name, r.verified_value_number AS value_number,
       r.verified_unit AS unit, r.verified_low AS low, r.verified_high AS high,
       e.report_date AS observed_on,
       CASE WHEN r.verified_low IS NULL AND r.verified_high IS NULL THEN 'unknown'
            WHEN r.verified_low IS NOT NULL AND r.verified_value_number < r.verified_low THEN 'below_range'
            WHEN r.verified_high IS NOT NULL AND r.verified_value_number > r.verified_high THEN 'above_range'
            ELSE 'within_range' END AS range_status
FROM lab_extraction_results e JOIN lab_review_state r USING (result_id)
WHERE r.status = 'verified' AND r.verified_value_number IS NOT NULL
  AND NULLIF(trim(r.verified_unit), '') IS NOT NULL
  AND NULLIF(trim(e.canonical_test_key), '') IS NOT NULL AND e.report_date IS NOT NULL
  AND r.reviewed_by IS NOT NULL AND r.reviewed_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_review_state_verified ON lab_review_state(status, result_id);
ALTER TABLE lab_review_state ADD COLUMN IF NOT EXISTS version integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS lab_explanation_drafts (
  explanation_id text PRIMARY KEY,
  patient_id text NOT NULL,
  document_id text NOT NULL REFERENCES medical_documents(document_id) ON DELETE RESTRICT,
  language text NOT NULL CHECK (language IN ('en','ar')),
  explanation_text text NOT NULL DEFAULT '',
  text_en text NOT NULL DEFAULT '',
  text_ar text NOT NULL DEFAULT '',
  sources jsonb NOT NULL DEFAULT '[]'::jsonb,
  review_status text NOT NULL CHECK (review_status IN ('pending','approved','rejected')) DEFAULT 'pending',
  generation_status text NOT NULL DEFAULT 'generating' CHECK (generation_status IN ('generating','ready','failed')),
  generation_error_code text NULL,
  error_message text NULL,
  reviewed_by text NULL,
  reviewed_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE lab_explanation_drafts ADD COLUMN IF NOT EXISTS text_en text NOT NULL DEFAULT '';
ALTER TABLE lab_explanation_drafts ADD COLUMN IF NOT EXISTS text_ar text NOT NULL DEFAULT '';
ALTER TABLE lab_explanation_drafts ADD COLUMN IF NOT EXISTS generation_status text NOT NULL DEFAULT 'generating';
ALTER TABLE lab_explanation_drafts ADD COLUMN IF NOT EXISTS generation_error_code text;
ALTER TABLE lab_explanation_drafts ADD COLUMN IF NOT EXISTS error_message text;
UPDATE lab_explanation_drafts SET text_en=explanation_text WHERE text_en='' AND language='en' AND explanation_text<>'';
UPDATE lab_explanation_drafts SET text_ar=explanation_text WHERE text_ar='' AND language='ar' AND explanation_text<>'';
UPDATE lab_explanation_drafts SET generation_status='ready' WHERE generation_status='generating' AND explanation_text<>'';
DO $$ BEGIN
  ALTER TABLE lab_explanation_drafts ADD CONSTRAINT chk_explanation_generation_status
    CHECK (generation_status IN ('generating','ready','failed'));
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
CREATE INDEX IF NOT EXISTS idx_explanations_patient_document ON lab_explanation_drafts(patient_id, document_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_explanations_generation_status ON lab_explanation_drafts(generation_status, created_at);
COMMIT;
