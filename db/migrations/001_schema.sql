-- =====================================================================
-- MedAssist AI : shared PostgreSQL schema  (v0.1, aligned with api-contract v0.1)
-- Run order:  01_schema.sql  ->  (02_knowledge_vectors_optional.sql)  ->  03_seed_demo.sql
--
-- Conventions (from api-contract.md, Part 2)
--   * IDs are TEXT with a prefix: pat_001, doc_003, apt_0001, rem_0001, fu_0001 ...
--     Each table generates its own ID by default, so n8n can just INSERT.
--   * Column names are snake_case and match the contract field names.
--   * All timestamps are TIMESTAMPTZ. The contract shows +02:00 (Egypt winter time).
--     Set the DB / session time zone to Africa/Cairo and format in the API layer.
--     NOTE (open item #2): Egypt uses DST in summer (+03:00), so a fixed +02:00
--     would be wrong from about April to October. Decide this as a team.
--   * Allowed values are enforced with CHECK constraints (contract 2.6).
--   * SYNTHETIC DATA ONLY. No real patients.
--
-- Owners: Mazen (appointments, reminders, followups) | Nourhan (knowledge, education)
--         Karim (alerts, approvals, audit, timeline)  | Mahmoud (core: patients, doctors, visits)
-- =====================================================================

SET client_min_messages = warning;
SET TIME ZONE 'Africa/Cairo';

-- ---------------------------------------------------------------------
-- 0. Helpers
-- ---------------------------------------------------------------------

-- Build IDs like  prefix_0001  from a sequence.
CREATE OR REPLACE FUNCTION gen_id(prefix text, seq regclass, width int DEFAULT 4)
RETURNS text LANGUAGE sql VOLATILE AS $$
  SELECT prefix || '_' || lpad(nextval(seq)::text, width, '0')
$$;

-- Keep updated_at fresh.
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- Block UPDATE / DELETE on append-only tables (audit_log, approvals).
CREATE OR REPLACE FUNCTION forbid_change()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% is append-only', TG_TABLE_NAME USING ERRCODE = 'P0001';
END $$;

CREATE SEQUENCE IF NOT EXISTS user_seq;
CREATE SEQUENCE IF NOT EXISTS pat_seq;
CREATE SEQUENCE IF NOT EXISTS doc_seq;
CREATE SEQUENCE IF NOT EXISTS visit_seq;
CREATE SEQUENCE IF NOT EXISTS obs_seq;
CREATE SEQUENCE IF NOT EXISTS med_seq;
CREATE SEQUENCE IF NOT EXISTS pdoc_seq;
CREATE SEQUENCE IF NOT EXISTS apt_seq;
CREATE SEQUENCE IF NOT EXISTS rem_seq;
CREATE SEQUENCE IF NOT EXISTS fu_seq;
CREATE SEQUENCE IF NOT EXISTS kdoc_seq;
CREATE SEQUENCE IF NOT EXISTS chunk_seq;
CREATE SEQUENCE IF NOT EXISTS edu_seq;
CREATE SEQUENCE IF NOT EXISTS ana_seq;
CREATE SEQUENCE IF NOT EXISTS alt_seq;
CREATE SEQUENCE IF NOT EXISTS rule_seq;
CREATE SEQUENCE IF NOT EXISTS appr_seq;
CREATE SEQUENCE IF NOT EXISTS aud_seq;

-- ---------------------------------------------------------------------
-- 1. CORE  (Mahmoud): users, patients, doctors, visits, observations,
--                     medications, documents
-- ---------------------------------------------------------------------

CREATE TABLE users (
  user_id       text PRIMARY KEY DEFAULT gen_id('user', 'user_seq', 3),
  role          text NOT NULL CHECK (role IN ('patient','doctor','admin','system')),
  display_name  text NOT NULL,
  email         text UNIQUE,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE patients (
  patient_id    text PRIMARY KEY DEFAULT gen_id('pat', 'pat_seq', 3),
  user_id       text UNIQUE REFERENCES users(user_id),
  full_name     text NOT NULL,                 -- synthetic names only
  date_of_birth date,
  sex           text CHECK (sex IN ('female','male','other')),
  language      text NOT NULL DEFAULT 'en' CHECK (language IN ('ar','en')),
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE doctors (
  doctor_id     text PRIMARY KEY DEFAULT gen_id('doc', 'doc_seq', 3),
  user_id       text UNIQUE REFERENCES users(user_id),
  full_name     text NOT NULL,                 -- shown as doctor_name
  specialty     text,
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE visits (
  visit_id       text PRIMARY KEY DEFAULT gen_id('visit', 'visit_seq', 4),
  patient_id     text NOT NULL REFERENCES patients(patient_id),
  doctor_id      text REFERENCES doctors(doctor_id),
  appointment_id text,                         -- FK added below (appointments created later)
  visit_at       timestamptz NOT NULL,
  visit_type     text NOT NULL DEFAULT 'consultation'
                 CHECK (visit_type IN ('consultation','followup','emergency','lab','other')),
  title          text,                         -- short, neutral label for the timeline
  created_at     timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_visits_patient_time ON visits (patient_id, visit_at DESC);

-- Vitals and lab results (one row per measurement). Feeds the timeline and safety rules.
CREATE TABLE observations (
  observation_id text PRIMARY KEY DEFAULT gen_id('obs', 'obs_seq', 5),
  patient_id     text NOT NULL REFERENCES patients(patient_id),
  visit_id       text REFERENCES visits(visit_id),
  category       text NOT NULL CHECK (category IN ('vital','lab')),
  code           text NOT NULL,                -- e.g. 'hba1c', 'bp_systolic', 'heart_rate'
  display_name   text NOT NULL,
  value_numeric  numeric,
  value_text     text,
  unit           text,
  reference_low  numeric,
  reference_high numeric,
  observed_at    timestamptz NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (value_numeric IS NOT NULL OR value_text IS NOT NULL)
);
CREATE INDEX idx_obs_patient_time ON observations (patient_id, observed_at DESC);
CREATE INDEX idx_obs_patient_code ON observations (patient_id, code, observed_at DESC);

CREATE TABLE medications (
  medication_id  text PRIMARY KEY DEFAULT gen_id('med', 'med_seq', 4),
  patient_id     text NOT NULL REFERENCES patients(patient_id),
  prescribed_by  text REFERENCES doctors(doctor_id),
  name           text NOT NULL,                -- synthetic drug names only ("Demo-Drug")
  dose           text,
  frequency_text text,
  start_date     date NOT NULL,
  end_date       date,
  is_active      boolean NOT NULL DEFAULT true,
  created_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (end_date IS NULL OR end_date >= start_date)
);
CREATE INDEX idx_med_patient ON medications (patient_id, start_date DESC);

-- Patient-side files (lab report PDFs, scans...). Not the knowledge base.
CREATE TABLE documents (
  document_id   text PRIMARY KEY DEFAULT gen_id('pdoc', 'pdoc_seq', 4),
  patient_id    text NOT NULL REFERENCES patients(patient_id),
  visit_id      text REFERENCES visits(visit_id),
  title         text NOT NULL,
  doc_type      text NOT NULL DEFAULT 'other' CHECK (doc_type IN ('lab_report','imaging','note','other')),
  file_url      text NOT NULL,
  uploaded_by   text REFERENCES users(user_id),
  uploaded_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_documents_patient ON documents (patient_id, uploaded_at DESC);

-- ---------------------------------------------------------------------
-- 2. APPOINTMENTS & REMINDERS  (Mazen)   M1-M10
-- ---------------------------------------------------------------------

-- Free / taken slots. slot_id follows the contract example: slot_20261110_0900_doc_003
CREATE TABLE doctor_slots (
  slot_id    text PRIMARY KEY,
  doctor_id  text NOT NULL REFERENCES doctors(doctor_id),
  start_at   timestamptz NOT NULL,
  end_at     timestamptz NOT NULL,
  CHECK (end_at > start_at),
  UNIQUE (doctor_id, start_at)
);
CREATE INDEX idx_slots_start ON doctor_slots (start_at);

CREATE TABLE appointments (
  appointment_id text PRIMARY KEY DEFAULT gen_id('apt', 'apt_seq', 4),
  patient_id     text NOT NULL REFERENCES patients(patient_id),
  doctor_id      text NOT NULL REFERENCES doctors(doctor_id),
  slot_id        text REFERENCES doctor_slots(slot_id),
  start_at       timestamptz NOT NULL,         -- API field: start
  end_at         timestamptz NOT NULL,         -- API field: end
  status         text NOT NULL DEFAULT 'booked'
                 CHECK (status IN ('booked','cancelled','completed','missed')),
  reason_text    text,                         -- PRIVATE. Never log it, never put in audit.
  reminder_at    timestamptz,                  -- 24 h before start_at
  cancelled_at   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (end_at > start_at)
);
CREATE INDEX idx_apt_patient_start ON appointments (patient_id, start_at);
-- SLOT_TAKEN (409): the database itself refuses a second active booking for one slot.
CREATE UNIQUE INDEX uq_apt_active_slot ON appointments (slot_id) WHERE status = 'booked';

ALTER TABLE visits
  ADD CONSTRAINT fk_visits_appointment FOREIGN KEY (appointment_id) REFERENCES appointments(appointment_id);

CREATE TABLE reminder_preferences (
  patient_id  text PRIMARY KEY REFERENCES patients(patient_id),
  format      text NOT NULL DEFAULT 'text' CHECK (format IN ('text','visual','audio')),
  times       text[] NOT NULL DEFAULT ARRAY['09:00'],     -- 'HH:MM', 1..6, no duplicates
  language    text NOT NULL DEFAULT 'en' CHECK (language IN ('ar','en')),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  CHECK (cardinality(times) BETWEEN 1 AND 6)    -- duplicates / HH:MM format checked by trigger below
);

CREATE OR REPLACE FUNCTION check_reminder_times()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE t text;
BEGIN
  IF (SELECT count(DISTINCT x) FROM unnest(NEW.times) x) <> cardinality(NEW.times) THEN
    RAISE EXCEPTION 'INVALID_INPUT: duplicate times' USING ERRCODE = 'P0001';
  END IF;
  FOREACH t IN ARRAY NEW.times LOOP
    IF t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'INVALID_INPUT: bad time format' USING ERRCODE = 'P0001';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_reminder_times BEFORE INSERT OR UPDATE ON reminder_preferences
  FOR EACH ROW EXECUTE FUNCTION check_reminder_times();

CREATE TABLE reminders (
  reminder_id      text PRIMARY KEY DEFAULT gen_id('rem', 'rem_seq', 4),
  patient_id       text NOT NULL REFERENCES patients(patient_id),
  type             text NOT NULL CHECK (type IN ('appointment','medication','followup')),
  format           text NOT NULL CHECK (format IN ('text','visual','audio')),
  scheduled_at     timestamptz NOT NULL,
  status           text NOT NULL DEFAULT 'pending'
                   CHECK (status IN ('pending','sent','acknowledged','snoozed','dismissed')),
  lock_screen_text text NOT NULL DEFAULT 'You have a reminder in MedAssist',  -- ALWAYS generic (rule 2.7)
  title            text NOT NULL,
  body_text        text NOT NULL,
  icon             text NOT NULL CHECK (icon IN ('pill','calendar','heart','clipboard')),
  audio_url        text,
  audio_transcript text,
  -- what the reminder is about (appointment_id / medication_id / followup_id)
  related_type     text CHECK (related_type IN ('appointment','medication','followup')),
  related_id       text,
  snooze_minutes   int CHECK (snooze_minutes IN (5,10,15,30,60)),
  handled_at       timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  -- every audio has a transcript (rule 2.7)
  CHECK (audio_url IS NULL OR audio_transcript IS NOT NULL)
);
CREATE INDEX idx_rem_patient ON reminders (patient_id, scheduled_at DESC);
CREATE INDEX idx_rem_due ON reminders (scheduled_at) WHERE status IN ('pending','snoozed');

-- ---------------------------------------------------------------------
-- 3. FOLLOW-UPS  (Mazen)   M11-M13
-- ---------------------------------------------------------------------

-- Fixed, doctor-approved question set. The AI never invents questions.
-- choices example: [{"value":"better","label":{"en":"Better","ar":"أفضل"}}, ...]
CREATE TABLE followup_question_bank (
  question_id text PRIMARY KEY,                -- 'q1', 'q2' ...
  type        text NOT NULL CHECK (type IN ('choice','free')),
  text_en     text NOT NULL,
  text_ar     text NOT NULL,
  choices     jsonb NOT NULL DEFAULT '[]'::jsonb,
  is_active   boolean NOT NULL DEFAULT true,
  CHECK ((type = 'choice' AND jsonb_array_length(choices) > 0)
      OR (type = 'free'   AND jsonb_array_length(choices) = 0))
);

CREATE TABLE followups (
  followup_id text PRIMARY KEY DEFAULT gen_id('fu', 'fu_seq', 4),
  patient_id  text NOT NULL REFERENCES patients(patient_id),
  visit_id    text REFERENCES visits(visit_id),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','answered','expired')),
  expires_at  timestamptz NOT NULL,
  answered_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_fu_patient ON followups (patient_id, created_at DESC);
CREATE INDEX idx_fu_status ON followups (status, answered_at DESC);

CREATE TABLE followup_questions (               -- which questions a follow-up asks, in order
  followup_id text NOT NULL REFERENCES followups(followup_id) ON DELETE CASCADE,
  question_id text NOT NULL REFERENCES followup_question_bank(question_id),
  position    int  NOT NULL,
  PRIMARY KEY (followup_id, question_id)
);

CREATE TABLE followup_answers (
  followup_id  text NOT NULL REFERENCES followups(followup_id) ON DELETE CASCADE,
  question_id  text NOT NULL REFERENCES followup_question_bank(question_id),
  input_method text NOT NULL CHECK (input_method IN ('text','choice','voice')),
  choice       text CHECK (choice IN ('better','same','worse')),
  text         text,                           -- typed text, or the patient-corrected transcript
  audio_url    text,
  answered_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (followup_id, question_id),
  CHECK ((input_method = 'choice' AND choice IS NOT NULL)
      OR (input_method <> 'choice' AND choice IS NULL)),
  CHECK (input_method = 'voice' OR audio_url IS NULL)
);

-- ---------------------------------------------------------------------
-- 4. KNOWLEDGE BASE & EDUCATION  (Nourhan)   N1-N10
-- ---------------------------------------------------------------------

CREATE TABLE knowledge_documents (
  document_id       text PRIMARY KEY DEFAULT gen_id('kdoc', 'kdoc_seq', 4),
  title             text NOT NULL,
  organization      text,
  year              int CHECK (year BETWEEN 1900 AND 2100),
  topic             text,
  language          text NOT NULL DEFAULT 'en' CHECK (language IN ('ar','en')),
  original_filename text,
  file_url          text NOT NULL,
  status            text NOT NULL DEFAULT 'uploaded'
                    CHECK (status IN ('uploaded','extracting','chunking','embedding','stored','failed')),
  chunk_count       int NOT NULL DEFAULT 0,
  error_message     text,
  uploaded_by       text,                      -- user id, no FK so 'system' works too
  uploaded_at       timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_kdoc_topic ON knowledge_documents (topic, uploaded_at DESC);

-- Passages. The embedding column is added by 02_knowledge_vectors_optional.sql
-- (pgvector) once the team decides the embedding model / vector size (open item #4).
CREATE TABLE knowledge_chunks (
  chunk_id     text PRIMARY KEY DEFAULT gen_id('chunk', 'chunk_seq', 6),
  document_id  text NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE CASCADE,
  chunk_index  int  NOT NULL,
  page         int,
  text         text NOT NULL,                  -- stored exactly, never rewritten by AI
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (document_id, chunk_index)
);

CREATE TABLE education_content (
  content_id         text PRIMARY KEY DEFAULT gen_id('edu', 'edu_seq', 4),
  topic              text NOT NULL,
  language           text NOT NULL CHECK (language IN ('ar','en')),
  translation_group  text,                     -- rows sharing a value are translations of each other
  title              text NOT NULL,
  text               text NOT NULL,
  caption            text,
  image_url          text,
  image_alt_text     text,
  audio_url          text,
  audio_transcript   text NOT NULL,            -- always filled (rule 2.7)
  review_status      text NOT NULL DEFAULT 'pending'
                     CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by        text REFERENCES doctors(doctor_id),
  reviewed_at        timestamptz,
  review_reason      text,                     -- filled on reject
  requested_by       text,
  model              text,
  prompt_version     text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  -- an image must have alt text and a caption (rule 2.7)
  CHECK (image_url IS NULL OR (image_alt_text IS NOT NULL AND caption IS NOT NULL)),
  -- reviewed items must say who and when
  CHECK (review_status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX idx_edu_status ON education_content (review_status, created_at);
CREATE INDEX idx_edu_topic_lang ON education_content (topic, language);

-- Exact passages an item was written from. A snapshot is stored so sources
-- survive a re-ingest. document_id is RESTRICT => N5 delete gives DOCUMENT_IN_USE.
CREATE TABLE education_sources (
  source_id    bigserial PRIMARY KEY,
  content_id   text NOT NULL REFERENCES education_content(content_id) ON DELETE CASCADE,
  document_id  text NOT NULL REFERENCES knowledge_documents(document_id) ON DELETE RESTRICT,
  chunk_id     text REFERENCES knowledge_chunks(chunk_id) ON DELETE SET NULL,
  page         int,
  passage_text text NOT NULL,
  position     int NOT NULL DEFAULT 1
);
CREATE INDEX idx_edusrc_content ON education_sources (content_id, position);

-- ---------------------------------------------------------------------
-- 5. SAFETY, REVIEW & TRACKING  (Karim)
-- ---------------------------------------------------------------------

-- 5.1 AI analysis (follow-up summaries and any other AI result a doctor must review).
--     For follow-ups: entity_type='followup', entity_id=<followup_id>, kind='followup_summary'.
--     M13 maps review_status: pending -> "draft", approved -> "approved".
CREATE TABLE ai_analysis (
  analysis_id    text PRIMARY KEY DEFAULT gen_id('ana', 'ana_seq', 5),
  entity_type    text NOT NULL,
  entity_id      text NOT NULL,
  kind           text NOT NULL,                -- 'followup_summary', 'safety_classification' ...
  summary_text   text,                         -- restates what the patient said. No diagnosis.
  trend          text CHECK (trend IN ('improving','same','worsening','unknown')),
  flagged        boolean NOT NULL DEFAULT false,
  flag_reason    text,
  review_status  text NOT NULL DEFAULT 'pending'
                 CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by    text REFERENCES doctors(doctor_id),
  reviewed_at    timestamptz,
  review_reason  text,
  model          text,
  prompt_version text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (entity_type, entity_id, kind),
  CHECK (review_status = 'pending' OR (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL))
);
CREATE INDEX idx_ana_flagged ON ai_analysis (flagged, created_at DESC);

-- 5.2 Safety rules (the rule set). type 'threshold' | 'keyword' | 'trend' | 'ai'.
--     config examples:
--       {"code":"bp_systolic","op":">=","value":180}
--       {"keywords":["chest pain","can't breathe"],"language":"en"}
CREATE TABLE safety_rules (
  rule_id     text PRIMARY KEY DEFAULT gen_id('rule', 'rule_seq', 3),
  name        text NOT NULL UNIQUE,
  description text,
  rule_type   text NOT NULL CHECK (rule_type IN ('threshold','keyword','trend','ai')),
  config      jsonb NOT NULL DEFAULT '{}'::jsonb,
  severity    text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  is_active   boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

-- 5.3 Doctor alerts. Keep `reason` short and free of detailed health data.
CREATE TABLE alerts (
  alert_id         text PRIMARY KEY DEFAULT gen_id('alt', 'alt_seq', 4),
  patient_id       text NOT NULL REFERENCES patients(patient_id),
  source_type      text NOT NULL CHECK (source_type IN ('followup','observation','reminder','manual','ai')),
  source_id        text,
  severity         text NOT NULL CHECK (severity IN ('low','medium','high','critical')),
  reason           text NOT NULL,
  detected_by      text NOT NULL CHECK (detected_by IN ('rule','ai','manual')),
  rule_id          text REFERENCES safety_rules(rule_id),
  status           text NOT NULL DEFAULT 'open'
                   CHECK (status IN ('open','acknowledged','resolved','dismissed')),
  acknowledged_by  text REFERENCES doctors(doctor_id),
  acknowledged_at  timestamptz,
  resolved_by      text REFERENCES doctors(doctor_id),
  resolved_at      timestamptz,
  resolution_note  text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX idx_alerts_open ON alerts (status, severity, created_at DESC);
CREATE INDEX idx_alerts_patient ON alerts (patient_id, created_at DESC);
-- one open alert per source + rule, so a retried workflow cannot spam doctors
CREATE UNIQUE INDEX uq_alert_dedupe ON alerts (source_type, source_id, rule_id)
  WHERE status IN ('open','acknowledged') AND source_id IS NOT NULL AND rule_id IS NOT NULL;

-- 5.4 Approvals: append-only decision log (Part 5.4 of the contract).
CREATE TABLE approvals (
  approval_id    text PRIMARY KEY DEFAULT gen_id('appr', 'appr_seq', 5),
  entity_type    text NOT NULL CHECK (entity_type IN ('education_content','followup_summary')),
  entity_id      text NOT NULL,
  decision       text NOT NULL CHECK (decision IN ('approve','edit','reject')),
  reviewer_id    text NOT NULL REFERENCES doctors(doctor_id),
  edited_fields  jsonb,
  reason         text,
  review_status  text NOT NULL CHECK (review_status IN ('approved','rejected')),
  reviewed_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (decision <> 'reject' OR reason IS NOT NULL),
  CHECK (decision = 'edit' OR edited_fields IS NULL)
);
CREATE INDEX idx_appr_entity ON approvals (entity_type, entity_id, reviewed_at DESC);
CREATE TRIGGER trg_approvals_append_only BEFORE UPDATE OR DELETE ON approvals
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- 5.5 Audit log: append-only (Part 5.5). Ids only, never health details.
--     patient_id is an INTERNAL extra (not in the S5 request) so the timeline can show
--     audit events per patient. The audit workflow fills it when it can resolve it.
CREATE TABLE audit_log (
  audit_id       text PRIMARY KEY DEFAULT gen_id('aud', 'aud_seq', 6),
  occurred_at    timestamptz NOT NULL DEFAULT now(),
  actor          text NOT NULL,                -- user id, 'system', or workflow name
  action         text NOT NULL,
  workflow_id    text,
  entity_type    text,
  entity_id      text,
  model          text,
  prompt_version text,
  patient_id     text
);
CREATE INDEX idx_audit_time ON audit_log (occurred_at DESC);
CREATE INDEX idx_audit_entity ON audit_log (entity_type, entity_id, occurred_at DESC);
CREATE INDEX idx_audit_patient ON audit_log (patient_id, occurred_at DESC) WHERE patient_id IS NOT NULL;
CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION forbid_change();

-- ---------------------------------------------------------------------
-- 6. updated_at triggers
-- ---------------------------------------------------------------------
CREATE TRIGGER trg_upd_patients  BEFORE UPDATE ON patients             FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_apt       BEFORE UPDATE ON appointments         FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_prefs     BEFORE UPDATE ON reminder_preferences FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_kdoc      BEFORE UPDATE ON knowledge_documents  FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_edu       BEFORE UPDATE ON education_content    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_ana       BEFORE UPDATE ON ai_analysis          FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_rules     BEFORE UPDATE ON safety_rules         FOR EACH ROW EXECUTE FUNCTION set_updated_at();
CREATE TRIGGER trg_upd_alerts    BEFORE UPDATE ON alerts               FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- ---------------------------------------------------------------------
-- 7. KARIM'S FUNCTIONS  (called from n8n with one Postgres node each)
-- ---------------------------------------------------------------------

-- 7.1 log_audit(...)  ->  audit_id          (S5  POST /api/audit)
CREATE OR REPLACE FUNCTION log_audit(
  p_actor text, p_action text, p_workflow_id text DEFAULT NULL,
  p_entity_type text DEFAULT NULL, p_entity_id text DEFAULT NULL,
  p_model text DEFAULT NULL, p_prompt_version text DEFAULT NULL,
  p_patient_id text DEFAULT NULL
) RETURNS text LANGUAGE plpgsql AS $$
DECLARE v_id text;
BEGIN
  IF p_actor IS NULL OR btrim(p_actor) = '' OR p_action IS NULL OR btrim(p_action) = '' THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;
  INSERT INTO audit_log (actor, action, workflow_id, entity_type, entity_id, model, prompt_version, patient_id)
  VALUES (p_actor, p_action, p_workflow_id, p_entity_type, p_entity_id, p_model, p_prompt_version, p_patient_id)
  RETURNING audit_id INTO v_id;
  RETURN v_id;
END $$;

-- 7.2 apply_review(...)                      (S4  POST /api/approvals)
--     One atomic call. Raises an exception whose MESSAGE is the contract error code:
--       INVALID_INPUT (400) | ENTITY_NOT_FOUND (404) | ALREADY_REVIEWED (409)
--     The n8n Code node maps the message to the status code and error shape.
CREATE OR REPLACE FUNCTION apply_review(
  p_entity_type   text,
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
  v_allowed  text[];
  v_patient  text;
BEGIN
  -- ---- validate input -------------------------------------------------
  IF p_entity_type NOT IN ('education_content','followup_summary')
     OR p_decision NOT IN ('approve','edit','reject')
     OR p_entity_id IS NULL OR p_reviewer_id IS NULL
     OR (p_decision = 'reject' AND (p_reason IS NULL OR btrim(p_reason) = ''))
     OR (p_decision = 'edit' AND (p_edited_fields IS NULL OR jsonb_typeof(p_edited_fields) <> 'object'
                                  OR p_edited_fields = '{}'::jsonb))
     OR (p_decision <> 'edit' AND p_edited_fields IS NOT NULL AND p_edited_fields <> 'null'::jsonb)
     OR NOT EXISTS (SELECT 1 FROM doctors d WHERE d.doctor_id = p_reviewer_id AND d.is_active)
  THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  v_allowed := CASE p_entity_type
                 WHEN 'education_content' THEN ARRAY['title','text','caption','alt_text','audio_transcript']
                 ELSE ARRAY['ai_summary'] END;
  IF p_decision = 'edit' AND EXISTS (SELECT 1 FROM jsonb_object_keys(p_edited_fields) k WHERE k <> ALL (v_allowed)) THEN
    RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
  END IF;

  v_new := CASE WHEN p_decision = 'reject' THEN 'rejected' ELSE 'approved' END;

  -- ---- lock the target row, check state -------------------------------
  IF p_entity_type = 'education_content' THEN
    SELECT e.review_status INTO v_status FROM education_content e WHERE e.content_id = p_entity_id FOR UPDATE;
  ELSE
    SELECT a.review_status, f.patient_id INTO v_status, v_patient
      FROM ai_analysis a JOIN followups f ON f.followup_id = a.entity_id
     WHERE a.entity_type = 'followup' AND a.entity_id = p_entity_id AND a.kind = 'followup_summary'
       FOR UPDATE OF a;
  END IF;

  IF NOT FOUND THEN RAISE EXCEPTION 'ENTITY_NOT_FOUND' USING ERRCODE = 'P0001'; END IF;
  IF v_status <> 'pending' THEN RAISE EXCEPTION 'ALREADY_REVIEWED' USING ERRCODE = 'P0001'; END IF;

  -- ---- apply ----------------------------------------------------------
  IF p_entity_type = 'education_content' THEN
    -- content without sources must never reach patients
    IF v_new = 'approved' AND NOT EXISTS (SELECT 1 FROM education_sources s WHERE s.content_id = p_entity_id) THEN
      RAISE EXCEPTION 'INVALID_INPUT' USING ERRCODE = 'P0001';
    END IF;
    UPDATE education_content e SET
        title            = COALESCE(p_edited_fields->>'title', e.title),
        text             = COALESCE(p_edited_fields->>'text', e.text),
        caption          = COALESCE(p_edited_fields->>'caption', e.caption),
        image_alt_text   = COALESCE(p_edited_fields->>'alt_text', e.image_alt_text),
        audio_transcript = COALESCE(p_edited_fields->>'audio_transcript', e.audio_transcript),
        review_status = v_new, reviewed_by = p_reviewer_id, reviewed_at = v_now,
        review_reason = CASE WHEN v_new = 'rejected' THEN p_reason END
      WHERE e.content_id = p_entity_id;
  ELSE
    UPDATE ai_analysis a SET
        summary_text = COALESCE(p_edited_fields->>'ai_summary', a.summary_text),
        review_status = v_new, reviewed_by = p_reviewer_id, reviewed_at = v_now,
        review_reason = CASE WHEN v_new = 'rejected' THEN p_reason END
      WHERE a.entity_type = 'followup' AND a.entity_id = p_entity_id AND a.kind = 'followup_summary';
  END IF;

  INSERT INTO approvals (entity_type, entity_id, decision, reviewer_id, edited_fields, reason, review_status, reviewed_at)
  VALUES (p_entity_type, p_entity_id, p_decision, p_reviewer_id,
          CASE WHEN p_decision = 'edit' THEN p_edited_fields END,
          CASE WHEN p_decision = 'reject' THEN p_reason END,
          v_new, v_now);

  PERFORM log_audit(p_reviewer_id, 'review_' || p_decision, 'approvals', p_entity_type, p_entity_id,
                    NULL, NULL, v_patient);

  RETURN QUERY SELECT p_entity_type, p_entity_id, v_new, p_reviewer_id, v_now;
END $$;

-- ---------------------------------------------------------------------
-- 8. TIMELINE VIEW (Karim): everything about one patient on one axis.
--    The timeline-data workflow filters:  WHERE patient_id = $1 AND event_at BETWEEN ...
--    Titles are short and neutral. Detail is fetched by (entity_type, entity_id).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW timeline_events AS
  SELECT 'visit:' || v.visit_id AS event_id, v.patient_id, 'visit'::text AS event_type,
         v.visit_at AS event_at, COALESCE(v.title, initcap(v.visit_type)) AS title,
         NULL::text AS status, 'visit'::text AS entity_type, v.visit_id AS entity_id
    FROM visits v
  UNION ALL
  SELECT 'appointment:' || a.appointment_id, a.patient_id, 'appointment',
         a.start_at, 'Appointment', a.status, 'appointment', a.appointment_id
    FROM appointments a
  UNION ALL
  SELECT 'observation:' || o.observation_id, o.patient_id,
         CASE o.category WHEN 'lab' THEN 'lab' ELSE 'vital' END,
         o.observed_at, o.display_name,
         CASE WHEN o.value_numeric IS NOT NULL
               AND ((o.reference_low  IS NOT NULL AND o.value_numeric < o.reference_low)
                 OR (o.reference_high IS NOT NULL AND o.value_numeric > o.reference_high))
              THEN 'abnormal' ELSE 'normal' END,
         'observation', o.observation_id
    FROM observations o
  UNION ALL
  SELECT 'medication:' || m.medication_id, m.patient_id, 'medication',
         m.start_date::timestamptz, m.name,
         CASE WHEN m.is_active THEN 'active' ELSE 'stopped' END, 'medication', m.medication_id
    FROM medications m
  UNION ALL
  SELECT 'followup:' || f.followup_id, f.patient_id, 'followup',
         COALESCE(f.answered_at, f.created_at), 'Follow-up check-in', f.status, 'followup', f.followup_id
    FROM followups f
  UNION ALL
  SELECT 'ai_summary:' || a.analysis_id, f.patient_id, 'ai_summary',
         a.created_at, 'AI summary',
         CASE a.review_status WHEN 'pending' THEN 'draft' ELSE a.review_status END,
         'followup_summary', a.entity_id
    FROM ai_analysis a JOIN followups f ON a.entity_type = 'followup' AND f.followup_id = a.entity_id
   WHERE a.kind = 'followup_summary'
  UNION ALL
  SELECT 'alert:' || al.alert_id, al.patient_id, 'alert',
         al.created_at, 'Alert (' || al.severity || ')', al.status, 'alert', al.alert_id
    FROM alerts al
  UNION ALL
  SELECT 'audit:' || au.audit_id, au.patient_id, 'audit',
         au.occurred_at, au.action, NULL, 'audit', au.audit_id
    FROM audit_log au WHERE au.patient_id IS NOT NULL;
