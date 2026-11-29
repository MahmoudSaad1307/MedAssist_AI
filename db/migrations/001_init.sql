-- ====================================================================
-- MedAssist AI: Database Migration 001_init.sql
-- Author: Mahmoud (Senior Automation Engineer)
-- Area: Patient Data, Summarization, Doctor Briefings & Shared Tables
-- ====================================================================

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- 1. DOCTORS (Synthetic demo practitioners)
CREATE TABLE IF NOT EXISTS doctors (
    doctor_id   TEXT PRIMARY KEY,
    full_name   TEXT NOT NULL,
    specialty   TEXT NOT NULL,
    email       TEXT,
    phone       TEXT
);

-- 2. DOCTOR SLOTS (Supports Mazen's Appointment scheduling M1–M6)
CREATE TABLE IF NOT EXISTS doctor_slots (
    slot_id     TEXT PRIMARY KEY,
    doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    start_at    TIMESTAMPTZ NOT NULL,
    end_at      TIMESTAMPTZ NOT NULL,
    is_booked   BOOLEAN NOT NULL DEFAULT FALSE
);

-- 3. PATIENTS (Core Feature 1)
CREATE TABLE IF NOT EXISTS patients (
    patient_id    TEXT PRIMARY KEY,
    full_name     TEXT NOT NULL,
    date_of_birth DATE NOT NULL,
    gender        TEXT CHECK (gender IN ('male', 'female', 'other')),
    phone         TEXT,
    email         TEXT,
    language      TEXT NOT NULL DEFAULT 'ar' CHECK (language IN ('ar', 'en')),
    address       TEXT,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. MEDICAL HISTORY
CREATE TABLE IF NOT EXISTS medical_history (
    id            SERIAL PRIMARY KEY,
    patient_id    TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    condition     TEXT NOT NULL,
    diagnosed_on  DATE,
    status        TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'managed', 'resolved')),
    notes         TEXT
);

-- 5. MEDICATIONS
CREATE TABLE IF NOT EXISTS medications (
    id            SERIAL PRIMARY KEY,
    patient_id    TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    name          TEXT NOT NULL,
    dose          TEXT NOT NULL,
    frequency     TEXT NOT NULL,
    since         DATE,
    instructions  TEXT
);

-- 6. VISITS & AI CLINICAL SUMMARIES (Core Feature 2 & Doctor Approval Gate)
CREATE TABLE IF NOT EXISTS visits (
    visit_id          TEXT PRIMARY KEY,
    patient_id        TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    doctor_id         TEXT NOT NULL REFERENCES doctors(doctor_id),
    visited_at        TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reason            TEXT,
    summary_text      TEXT,
    summary_audio_url TEXT,
    approval_status   TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'rejected')),
    approved_by       TEXT,
    approved_at       TIMESTAMPTZ
);

-- 7. DAILY DOCTOR BRIEFINGS (Core Feature 13)
CREATE TABLE IF NOT EXISTS daily_briefings (
    briefing_id     TEXT PRIMARY KEY,
    doctor_id       TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    briefing_date   DATE NOT NULL,
    summary_text    TEXT NOT NULL,
    audio_url       TEXT,
    audio_transcript TEXT,
    agenda_items    JSONB NOT NULL DEFAULT '[]'::jsonb,
    urgent_alerts   JSONB NOT NULL DEFAULT '[]'::jsonb,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (doctor_id, briefing_date)
);

-- 8. SHARED AUDIT LOG (S5: Cross-cutting for all teammate workflows & LLM calls)
CREATE TABLE IF NOT EXISTS audit_log (
    audit_id        TEXT PRIMARY KEY,
    actor           TEXT NOT NULL,
    action          TEXT NOT NULL,
    workflow_id     TEXT NOT NULL,
    entity_type     TEXT,
    entity_id       TEXT,
    model           TEXT,
    prompt_version  TEXT,
    details         JSONB DEFAULT '{}'::jsonb,
    logged_at       TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. SHARED APPROVALS (S4: Standardized review gate for patient-facing content)
CREATE TABLE IF NOT EXISTS approvals (
    approval_id     TEXT PRIMARY KEY,
    entity_type     TEXT NOT NULL,
    entity_id       TEXT NOT NULL,
    review_status   TEXT NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending', 'approved', 'rejected')),
    reviewer_id     TEXT,
    reason          TEXT,
    edited_fields   JSONB,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    reviewed_at     TIMESTAMPTZ
);

-- ====================================================================
-- SYNTHETIC DEMO SEED DATA (Safe, privacy-compliant synthetic data)
-- ====================================================================

-- Seed Doctors
INSERT INTO doctors (doctor_id, full_name, specialty, email, phone) VALUES
('doc_003', 'د. طارق منصور التجريبي', 'الباطنة العامة', 'sample@medassist.local', '+201000000001'),
('doc_004', 'د. سارة التجريبية',      'أمراض القلب',    'sarah@medassist.local',  '+201000000002'),
('doc_005', 'د. أحمد حسن التجريبي',  'الغدد الصماء',   'ahmed@medassist.local',  '+201000000003')
ON CONFLICT (doctor_id) DO NOTHING;

-- Seed Doctor Slots (Cairo +02:00 Timezone)
INSERT INTO doctor_slots (slot_id, doctor_id, start_at, end_at, is_booked) VALUES
('slot_20261110_0900_doc_003', 'doc_003', '2026-11-10T09:00:00+02:00', '2026-11-10T09:30:00+02:00', TRUE),
('slot_20261113_0900_doc_003', 'doc_003', '2026-11-13T09:00:00+02:00', '2026-11-13T09:30:00+02:00', FALSE),
('slot_20261113_0930_doc_003', 'doc_003', '2026-11-13T09:30:00+02:00', '2026-11-13T10:00:00+02:00', FALSE),
('slot_20261114_1000_doc_004', 'doc_004', '2026-11-14T10:00:00+02:00', '2026-11-14T10:30:00+02:00', FALSE),
('slot_20261115_1500_doc_005', 'doc_005', '2026-11-15T15:00:00+02:00', '2026-11-15T15:30:00+02:00', FALSE)
ON CONFLICT (slot_id) DO NOTHING;

-- Seed Patients
INSERT INTO patients (patient_id, full_name, date_of_birth, gender, phone, email, language, address) VALUES
('pat_001', 'أحمد محمد التجريبي', '1980-05-15', 'male', '+201001234567', 'patient1@synthetic.local', 'ar', 'القاهرة، مصر'),
('pat_002', 'مريم حسن التجريبية', '1992-11-22', 'female', '+201009876543', 'patient2@synthetic.local', 'ar', 'الجيزة، مصر'),
('pat_003', 'خالد محمود التجريبي', '1975-03-08', 'male', '+201005551234', 'patient3@synthetic.local', 'ar', 'الإسكندرية، مصر')
ON CONFLICT (patient_id) DO NOTHING;

-- Seed Medical History
INSERT INTO medical_history (patient_id, condition, diagnosed_on, status, notes) VALUES
('pat_001', 'السكري من النوع الثاني', '2018-01-01', 'managed', 'الحالة مستقرة مع الالتزام بالأدوية الفموية وتعديل نمط الحياة الغذائي.'),
('pat_001', 'ارتفاع ضغط الدم الأساسي', '2020-06-15', 'managed', 'تحت السيطرة العلاجية مع المتابعة الدورية لضغط الدم.'),
('pat_002', 'قصور الغدة الدرقية', '2021-03-10', 'managed', 'يتطلب متابعة دورية لتحليل وظائف الغدة الدرقية TSH كل ستة أشهر.'),
('pat_003', 'الربو الشعبي المزمن', '2015-08-12', 'active', 'نوبات موسمية خفيفة تزداد عند التعرض للأتربة أو تغيرات الطقس.')
ON CONFLICT DO NOTHING;

-- Seed Medications
INSERT INTO medications (patient_id, name, dose, frequency, since, instructions) VALUES
('pat_001', 'Metformin HCl', '500 مليجرام', 'مرتين يومياً', '2018-02-01', 'يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مع الوجبات لتقليل اضطرابات المعدة.'),
('pat_001', 'Lisinopril', '10 مليجرام', 'مرة واحدة يومياً', '2020-07-01', 'يُؤخذ دواء Lisinopril بجرعة 10 مليجرام صباحاً كل يوم مع كوب ماء.'),
('pat_002', 'Levothyroxine Sodium', '50 ميكروجرام', 'مرة واحدة يومياً', '2021-04-01', 'يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام على معدة فارغة قبل الإفطار بـ 30 دقيقة.'),
('pat_003', 'Salbutamol Inhaler', '100 ميكروجرام/بخة', 'عند اللزوم', '2015-09-01', 'استخدم بخاخ Salbutamol Inhaler بجرعة بخة إلى بختين عند الشعور بضيق حاد في التنفس.')
ON CONFLICT DO NOTHING;

-- Seed Visits
INSERT INTO visits (visit_id, patient_id, doctor_id, visited_at, reason, summary_text, approval_status, approved_by, approved_at) VALUES
('visit_0042', 'pat_001', 'doc_003', '2026-11-04T10:00:00+02:00', 'متابعة ربع سنوية للسكري وضغط الدم',
'قراءات السكر الصائم مستقرة وضغط الدم 125/80 مم زئبق. يُنصح بالاستمرار على دواء Metformin HCl و Lisinopril بنفس الجرعات والحفاظ على نظام غذائي منخفض الصوديوم.',
'approved', 'doc_003', '2026-11-04T11:00:00+02:00')
ON CONFLICT (visit_id) DO NOTHING;

-- Seed Initial Audit Log
INSERT INTO audit_log (audit_id, actor, action, workflow_id, entity_type, entity_id, model, prompt_version, details) VALUES
('aud_000001', 'system_init', 'database_seeded', 'init_migration', 'database', 'medassist', NULL, NULL, '{"status": "initialized"}'::jsonb)
ON CONFLICT (audit_id) DO NOTHING;

