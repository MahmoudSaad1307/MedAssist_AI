-- ====================================================================
-- MedAssist AI: Database Migration 002_python_backend.sql
-- Author: Mahmoud
-- Purpose: Appointments table (shared with Mazen), Patient Summaries
--          table (draft/approval gate), Read-Aloud Jobs table, and
--          Approvals uniqueness constraint for 409 ALREADY_REVIEWED.
-- ====================================================================

-- 1. APPOINTMENTS (Shared contract table between Mazen M3/M4 & Mahmoud P5 Briefing)
CREATE TABLE IF NOT EXISTS appointments (
    appointment_id TEXT PRIMARY KEY,
    patient_id     TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    doctor_id      TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    slot_id        TEXT REFERENCES doctor_slots(slot_id),
    start_at       TIMESTAMPTZ NOT NULL,
    end_at         TIMESTAMPTZ NOT NULL,
    status         TEXT NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'cancelled', 'completed', 'missed')),
    reason_text    TEXT,
    reminder_at    TIMESTAMPTZ,
    created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_appointments_doctor_start ON appointments (doctor_id, start_at);
CREATE INDEX IF NOT EXISTS idx_appointments_patient_start ON appointments (patient_id, start_at);

-- 2. PATIENT SUMMARIES (Core Feature 2 — AI drafts gated by Doctor Approval)
CREATE TABLE IF NOT EXISTS patient_summaries (
    summary_id      TEXT PRIMARY KEY,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    summary         TEXT NOT NULL,
    sections        JSONB NOT NULL DEFAULT '[]'::jsonb,
    model           TEXT NOT NULL,
    prompt_version  TEXT NOT NULL,
    approval_status TEXT NOT NULL DEFAULT 'draft' CHECK (approval_status IN ('draft', 'approved', 'rejected')),
    reviewed_by     TEXT,
    reviewed_at     TIMESTAMPTZ,
    reject_reason   TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_patient_summaries_lookup ON patient_summaries (patient_id, language, created_at DESC);

-- 3. READ-ALOUD JOBS & CACHE (Multimedia Feature — Section-synced Audio + Transcript)
CREATE TABLE IF NOT EXISTS readaloud_jobs (
    job_id          TEXT PRIMARY KEY,
    summary_id      TEXT NOT NULL REFERENCES patient_summaries(summary_id) ON DELETE CASCADE,
    patient_id      TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    language        TEXT NOT NULL CHECK (language IN ('ar', 'en')),
    speed           NUMERIC(3,2) NOT NULL DEFAULT 1.00,
    status          TEXT NOT NULL DEFAULT 'done' CHECK (status IN ('queued', 'running', 'done', 'failed')),
    result          JSONB,
    error_code      TEXT,
    created_at      TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (summary_id, language, speed)
);

-- 4. UNIQUE CONSTRAINT ON APPROVALS (Enforces 409 ALREADY_REVIEWED per contract Part 5.4)
CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_entity_unique ON approvals (entity_type, entity_id);

-- ====================================================================
-- SEED SYNTHETIC APPOINTMENTS & SUMMARIES
-- ====================================================================

INSERT INTO appointments (appointment_id, patient_id, doctor_id, slot_id, start_at, end_at, status, reminder_at) VALUES
('apt_0001', 'pat_001', 'doc_003', 'slot_20261110_0900_doc_003', '2026-11-12T09:00:00+02:00', '2026-11-12T09:30:00+02:00', 'booked', '2026-11-11T09:00:00+02:00'),
('apt_0002', 'pat_002', 'doc_003', 'slot_20261113_0930_doc_003', '2026-11-12T10:30:00+02:00', '2026-11-12T11:00:00+02:00', 'booked', '2026-11-11T10:30:00+02:00'),
('apt_0003', 'pat_003', 'doc_003', NULL,                         '2026-11-12T13:00:00+02:00', '2026-11-12T13:30:00+02:00', 'booked', '2026-11-11T13:00:00+02:00')
ON CONFLICT (appointment_id) DO NOTHING;

INSERT INTO patient_summaries (summary_id, patient_id, language, summary, sections, model, prompt_version, approval_status, reviewed_by, reviewed_at, created_at) VALUES
(
    'sum_pat_001_ar',
    'pat_001',
    'ar',
    'ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، وكلاهما مستقر مع الاستمرار على Metformin HCl و Lisinopril. هذا الملخص للتوضيح فقط ولا يعد تشخيصاً طبياً جديداً.',
    '[
      {"heading": "الحالات الطبية المسجلة", "text": "السكري من النوع الثاني منذ عام 2018 وارتفاع ضغط الدم الأساسي منذ عام 2020."},
      {"heading": "الأدوية الحالية", "text": "يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً."},
      {"heading": "ملاحظات آخر زيارة", "text": "قراءات السكر الصائم وضغط الدم مستقرة، مع التوصية بالاستمرار على نفس الخطة الدوائية."}
    ]'::jsonb,
    'qwen2.5:7b',
    'summary_v1',
    'approved',
    'doc_003',
    '2026-11-04T11:00:00+02:00',
    '2026-11-04T10:30:00+02:00'
),
(
    'sum_pat_001_en',
    'pat_001',
    'en',
    'ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، مع الاستمرار على Metformin HCl و Lisinopril تحت إشراف الطبيب.',
    '[
      {"heading": "الحالات الطبية المسجلة", "text": "السكري من النوع الثاني وارتفاع ضغط الدم الأساسي في حالة مستقرة."},
      {"heading": "الأدوية الحالية", "text": "دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً."},
      {"heading": "ملاحظات آخر زيارة", "text": "مستوى السكر الصائم وضغط الدم في نطاق مستقر مع الالتزام بالعلاج."}
    ]'::jsonb,
    'qwen2.5:7b',
    'summary_v1',
    'approved',
    'doc_003',
    '2026-11-04T11:00:00+02:00',
    '2026-11-04T10:30:00+02:00'
),
(
    'sum_pat_002_en',
    'pat_002',
    'en',
    'ملخص السجل الطبي المبسط: المريضة تعاني من قصور الغدة الدرقية وتتناول دواء Levothyroxine Sodium يومياً. هذه المسودة بانتظار مراجعة واعتماد الطبيب.',
    '[
      {"heading": "الحالات الطبية المسجلة", "text": "قصور الغدة الدرقية منذ مارس 2021 مع متابعة دورية لتحليل TSH."},
      {"heading": "الأدوية الحالية", "text": "يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام مرة واحدة يومياً على معدة فارغة قبل الإفطار بـ 30 دقيقة."}
    ]'::jsonb,
    'qwen2.5:7b',
    'summary_v1',
    'draft',
    NULL,
    NULL,
    '2026-11-10T09:15:00+02:00'
)
ON CONFLICT (summary_id) DO NOTHING;

