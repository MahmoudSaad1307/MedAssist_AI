-- =====================================================================
-- Demo seed data. SYNTHETIC ONLY. Matches the IDs used in api-contract.md examples.
-- Safe to run once on an empty schema (01_schema.sql).
-- =====================================================================
SET TIME ZONE 'Africa/Cairo';

INSERT INTO users (user_id, role, display_name) VALUES
  ('user_001', 'admin',   'Demo Admin'),
  ('user_002', 'patient', 'Demo Patient One'),
  ('user_003', 'doctor',  'Dr. Demo Sample'),
  ('user_004', 'doctor',  'Dr. Demo Second'),
  ('system',   'system',  'MedAssist System');

INSERT INTO patients (patient_id, user_id, full_name, date_of_birth, sex, language) VALUES
  ('pat_001', 'user_002', 'Demo Patient One', '1980-05-12', 'female', 'ar'),
  ('pat_002', NULL,       'Demo Patient Two', '1972-09-30', 'male',   'en');

INSERT INTO doctors (doctor_id, user_id, full_name, specialty) VALUES
  ('doc_003', 'user_003', 'Dr. Demo Sample', 'Internal medicine'),
  ('doc_004', 'user_004', 'Dr. Demo Second', 'Endocrinology');

-- Sequences continue after the seeded ids
SELECT setval('pat_seq', 2), setval('doc_seq', 4), setval('user_seq', 4);

-- Slots next week (Mon 9 Nov 2026) for doc_003
INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at) VALUES
  ('slot_20261110_0900_doc_003', 'doc_003', '2026-11-10 09:00+02', '2026-11-10 09:30+02'),
  ('slot_20261110_0930_doc_003', 'doc_003', '2026-11-10 09:30+02', '2026-11-10 10:00+02'),
  ('slot_20261110_1400_doc_003', 'doc_003', '2026-11-10 14:00+02', '2026-11-10 14:30+02');

INSERT INTO appointments (patient_id, doctor_id, slot_id, start_at, end_at, reminder_at)
VALUES ('pat_001', 'doc_003', 'slot_20261110_0930_doc_003',
        '2026-11-10 09:30+02', '2026-11-10 10:00+02', '2026-11-09 09:30+02');

INSERT INTO visits (visit_id, patient_id, doctor_id, visit_at, visit_type, title) VALUES
  ('visit_0041', 'pat_001', 'doc_003', '2026-09-15 10:00+02', 'consultation', 'Routine consultation'),
  ('visit_0042', 'pat_001', 'doc_003', '2026-11-02 11:00+02', 'consultation', 'Follow-up consultation');
SELECT setval('visit_seq', 42);

INSERT INTO observations (patient_id, visit_id, category, code, display_name, value_numeric, unit, reference_low, reference_high, observed_at) VALUES
  ('pat_001', 'visit_0041', 'lab',   'hba1c',       'HbA1c',            7.8, '%',    4.0,  5.6, '2026-09-15 10:30+02'),
  ('pat_001', 'visit_0042', 'lab',   'hba1c',       'HbA1c',            7.1, '%',    4.0,  5.6, '2026-11-02 11:30+02'),
  ('pat_001', 'visit_0042', 'vital', 'bp_systolic', 'Systolic pressure', 128, 'mmHg', 90,  120, '2026-11-02 11:05+02'),
  ('pat_001', 'visit_0042', 'vital', 'heart_rate',  'Heart rate',        76, 'bpm',   60,  100, '2026-11-02 11:05+02');

INSERT INTO medications (patient_id, prescribed_by, name, dose, frequency_text, start_date) VALUES
  ('pat_001', 'doc_003', 'Demo-Drug', '10 mg', 'once daily, evening', '2026-09-15');

INSERT INTO reminder_preferences (patient_id, format, times, language) VALUES
  ('pat_001', 'audio', ARRAY['08:00','20:00'], 'ar');

INSERT INTO reminders (patient_id, type, format, scheduled_at, title, body_text, icon, audio_url, audio_transcript, related_type, related_id)
VALUES ('pat_001', 'medication', 'audio', '2026-11-06 20:00+02',
        'Time for your evening medication', 'Take Demo-Drug 10 mg with water', 'pill',
        'https://example.local/audio/rem_0001.mp3',
        'It is time for your evening medication. Take Demo-Drug 10 milligrams with water.',
        'medication', 'med_0001');

-- Fixed, doctor-approved follow-up questions
INSERT INTO followup_question_bank (question_id, type, text_en, text_ar, choices) VALUES
  ('q1', 'choice', 'How are you feeling compared to your last visit?', 'كيف تشعر مقارنة بزيارتك الأخيرة؟',
   '[{"value":"better","label":{"en":"Better","ar":"أفضل"}},
     {"value":"same","label":{"en":"The same","ar":"كما هو"}},
     {"value":"worse","label":{"en":"Worse","ar":"أسوأ"}}]'),
  ('q2', 'free', 'Is there anything else you want your doctor to know?', 'هل هناك شيء آخر تريد أن يعرفه طبيبك؟', '[]');

INSERT INTO followups (followup_id, patient_id, visit_id, status, expires_at, answered_at) VALUES
  ('fu_0001', 'pat_001', 'visit_0042', 'answered', '2026-11-11 23:59+02', '2026-11-05 09:12+02'),
  ('fu_0002', 'pat_001', 'visit_0042', 'pending',  '2026-11-13 23:59+02', NULL);
INSERT INTO followup_questions (followup_id, question_id, position) VALUES
  ('fu_0001','q1',1),('fu_0001','q2',2),('fu_0002','q1',1),('fu_0002','q2',2);
SELECT setval('fu_seq', 2);

INSERT INTO followup_answers (followup_id, question_id, input_method, choice, text, audio_url) VALUES
  ('fu_0001', 'q1', 'choice', 'worse', NULL, NULL),
  ('fu_0001', 'q2', 'voice',  NULL, 'The pain is still there at night', 'https://example.local/audio/answer_q2.wav');

INSERT INTO ai_analysis (entity_type, entity_id, kind, summary_text, trend, flagged, flag_reason, model, prompt_version) VALUES
  ('followup', 'fu_0001', 'followup_summary',
   'Patient says they feel worse and that pain continues at night.', 'worsening', true,
   'Patient reports symptoms are worse', 'demo-model', 'followup_summary_v1');

-- Knowledge base + education (pending review) so approvals can be tested
INSERT INTO knowledge_documents (document_id, title, organization, year, topic, language, original_filename, file_url, status, chunk_count, uploaded_by)
VALUES ('kdoc_0001', 'Example Guideline Title', 'WHO', 2023, 'diabetes', 'en', 'example_guideline.pdf',
        'http://gateway:8000/files/example_guideline.pdf', 'stored', 1, 'user_001');
SELECT setval('kdoc_seq', 1);
INSERT INTO knowledge_chunks (chunk_id, document_id, chunk_index, page, text) VALUES
  ('chunk_000123', 'kdoc_0001', 1, 14, 'Example passage text taken from the source document.');
SELECT setval('chunk_seq', 123);

INSERT INTO education_content (content_id, topic, language, translation_group, title, text, caption, image_url, image_alt_text, audio_transcript, requested_by)
VALUES
  ('edu_0001', 'hba1c', 'en', 'tg_hba1c', 'What is HbA1c?',
   'Plain-language explanation written only from the cited sources.',
   'A simple diagram of how HbA1c reflects average blood sugar.', 'https://example.local/images/hba1c.png',
   'Diagram showing blood sugar levels over three months being averaged into one HbA1c number.',
   'Spoken version of the same explanation, written out.', 'user_001'),
  ('edu_0002', 'hba1c', 'ar', 'tg_hba1c', 'ما هو السكر التراكمي؟',
   'شرح مبسط مكتوب من المصادر المذكورة فقط.', NULL, NULL, NULL,
   'النسخة المنطوقة من نفس الشرح مكتوبة.', 'user_001');
SELECT setval('edu_seq', 2);
INSERT INTO education_sources (content_id, document_id, chunk_id, page, passage_text, position) VALUES
  ('edu_0001', 'kdoc_0001', 'chunk_000123', 14, 'Example passage text taken from the source document.', 1),
  ('edu_0002', 'kdoc_0001', 'chunk_000123', 14, 'Example passage text taken from the source document.', 1);

-- Safety rules (starter set; Karim to tune and test)
INSERT INTO safety_rules (name, description, rule_type, config, severity) VALUES
  ('bp_systolic_very_high', 'Systolic pressure at or above 180', 'threshold',
   '{"code":"bp_systolic","op":">=","value":180}', 'critical'),
  ('followup_worse', 'Patient answers "worse" to the comparison question', 'trend',
   '{"question_id":"q1","choice":"worse"}', 'medium'),
  ('urgent_symptom_words_en', 'Urgent symptom keywords in free text', 'keyword',
   '{"language":"en","keywords":["chest pain","can''t breathe","fainted"]}', 'high'),
  ('ai_urgency_classifier', 'Ollama classification of free-text answers', 'ai',
   '{"prompt_version":"safety_v1"}', 'high');

INSERT INTO alerts (patient_id, source_type, source_id, severity, reason, detected_by, rule_id)
SELECT 'pat_001', 'followup', 'fu_0001', 'medium', 'Patient reports symptoms are worse', 'rule', rule_id
  FROM safety_rules WHERE name = 'followup_worse';

SELECT log_audit('system', 'seed_loaded', 'seed', NULL, NULL, NULL, NULL, NULL);
