-- Synthetic demo data ONLY: skipped automatically when APP_ENV=production.
INSERT INTO patients (patient_id, patient_name) VALUES
    ('pat_001', 'Demo Patient One'),
    ('pat_002', 'Demo Patient Two'),
    ('pat_003', 'Demo Patient Three')
ON CONFLICT (patient_id) DO NOTHING;

INSERT INTO medications (medication_id, patient_id, name, dose) VALUES
    ('med_001', 'pat_001', 'Demo-Drug', '10 mg with water'),
    ('med_002', 'pat_002', 'Sample-Tab', '5 mg after breakfast')
ON CONFLICT (medication_id) DO NOTHING;
