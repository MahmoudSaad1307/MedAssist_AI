-- Synthetic demo data only: no real patients, ever (api-contract.md 2.7).
-- Time slots are not here: the service adds slots for the coming days when it starts (app/seed.py).

-- Doctors are not here either: the service writes them when it starts (app/doctors.py), the same doctors
-- as the team database and the website's clinic pages.

INSERT INTO patients (patient_id, patient_name) VALUES
    ('pat_001', 'Demo Patient One'),
    ('pat_002', 'Demo Patient Two'),
    ('pat_003', 'Demo Patient Three');

INSERT INTO medications (medication_id, patient_id, name, dose) VALUES
    ('med_001', 'pat_001', 'Demo-Drug', '10 mg with water'),
    ('med_002', 'pat_002', 'Sample-Tab', '5 mg after breakfast');

INSERT INTO followup_questions (question_id, language, position, text, type, choices) VALUES
    ('q1', 'en', 1, 'How are you feeling compared to your last visit?', 'choice',
     '[{"value": "better", "label": "Better"}, {"value": "same", "label": "The same"}, {"value": "worse", "label": "Worse"}]'),
    ('q1', 'ar', 1, 'كيف تشعر مقارنة بزيارتك الأخيرة؟', 'choice',
     '[{"value": "better", "label": "أفضل"}, {"value": "same", "label": "كما هو"}, {"value": "worse", "label": "أسوأ"}]'),
    ('q2', 'en', 2, 'Is there anything else you want your doctor to know?', 'free', '[]'),
    ('q2', 'ar', 2, 'هل هناك أي شيء آخر تريد أن يعرفه طبيبك؟', 'free', '[]');
