-- ====================================================================
-- MedAssist Clinic: Migration 003_clinic_platform.sql
-- Complete Clinic Platform: Users, Auth, Specialties, Branches,
-- Doctors Profiles & Schedules, Reviews, and Remaining SDD Tables
-- ====================================================================

-- 1. SPECIALTIES
CREATE TABLE IF NOT EXISTS specialties (
    specialty_id   TEXT PRIMARY KEY,
    slug           TEXT UNIQUE NOT NULL,
    name_ar        TEXT NOT NULL,
    name_en        TEXT NOT NULL,
    description_ar TEXT NOT NULL,
    description_en TEXT NOT NULL,
    icon_name      TEXT NOT NULL DEFAULT 'Stethoscope',
    display_order  INTEGER NOT NULL DEFAULT 0,
    is_active      BOOLEAN NOT NULL DEFAULT TRUE
);

-- 2. CLINIC BRANCHES
CREATE TABLE IF NOT EXISTS clinic_branches (
    branch_id        TEXT PRIMARY KEY,
    name_ar          TEXT NOT NULL,
    name_en          TEXT NOT NULL,
    city_ar          TEXT NOT NULL,
    city_en          TEXT NOT NULL,
    address_ar       TEXT NOT NULL,
    address_en       TEXT NOT NULL,
    phone            TEXT NOT NULL,
    working_hours_ar TEXT NOT NULL,
    working_hours_en TEXT NOT NULL,
    is_active        BOOLEAN NOT NULL DEFAULT TRUE
);

-- 3. EXTEND DOCTORS TABLE
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS specialty_id TEXT REFERENCES specialties(specialty_id);
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS branch_id TEXT REFERENCES clinic_branches(branch_id);
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS full_name_en TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS title_ar TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS title_en TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS bio_ar TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS bio_en TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS qualifications_ar TEXT;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS experience_years INTEGER DEFAULT 8;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS consultation_fee INTEGER DEFAULT 350;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS languages TEXT[] DEFAULT ARRAY['ar', 'en'];
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rating_avg NUMERIC(3,2) DEFAULT 4.80;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS rating_count INTEGER DEFAULT 0;
ALTER TABLE doctors ADD COLUMN IF NOT EXISTS is_accepting_bookings BOOLEAN DEFAULT TRUE;

-- 4. DOCTOR WEEKLY SCHEDULES & REVIEWS
CREATE TABLE IF NOT EXISTS doctor_schedules (
    schedule_id TEXT PRIMARY KEY,
    doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    day_of_week INTEGER NOT NULL CHECK (day_of_week BETWEEN 0 AND 6),
    start_time  TIME NOT NULL,
    end_time    TIME NOT NULL,
    slot_minutes INTEGER NOT NULL DEFAULT 30,
    is_active   BOOLEAN NOT NULL DEFAULT TRUE
);

CREATE TABLE IF NOT EXISTS doctor_reviews (
    review_id   TEXT PRIMARY KEY,
    doctor_id   TEXT NOT NULL REFERENCES doctors(doctor_id) ON DELETE CASCADE,
    patient_id  TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    rating      INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
    comment     TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. USERS & AUTHENTICATION
CREATE TABLE IF NOT EXISTS users (
    user_id            TEXT PRIMARY KEY,
    email              TEXT UNIQUE NOT NULL,
    phone              TEXT,
    password_hash      TEXT NOT NULL,
    full_name          TEXT NOT NULL,
    role               TEXT NOT NULL CHECK (role IN ('patient', 'doctor', 'admin')),
    patient_id         TEXT REFERENCES patients(patient_id) ON DELETE SET NULL,
    doctor_id          TEXT REFERENCES doctors(doctor_id) ON DELETE SET NULL,
    preferred_language TEXT NOT NULL DEFAULT 'ar' CHECK (preferred_language IN ('ar', 'en')),
    avatar_url         TEXT,
    is_active          BOOLEAN NOT NULL DEFAULT TRUE,
    created_at         TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    last_login_at      TIMESTAMPTZ
);

-- 6. REMAINING SDD CLINICAL TABLES (Safety, Notes, Labs, Timeline, Rules)
CREATE TABLE IF NOT EXISTS rules_config (
    rule_id      TEXT PRIMARY KEY,
    rule_name_ar TEXT NOT NULL,
    rule_name_en TEXT NOT NULL,
    parameter    TEXT NOT NULL,
    operator     TEXT NOT NULL CHECK (operator IN ('gt', 'lt', 'gte', 'lte')),
    threshold    NUMERIC(10,2) NOT NULL,
    unit         TEXT NOT NULL,
    priority     TEXT NOT NULL CHECK (priority IN ('elevated', 'urgent')),
    is_active    BOOLEAN NOT NULL DEFAULT TRUE,
    reviewed_by  TEXT,
    reviewed_at  TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS alerts (
    alert_id    TEXT PRIMARY KEY,
    source      TEXT NOT NULL,
    patient_id  TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    doctor_id   TEXT REFERENCES doctors(doctor_id),
    priority    TEXT NOT NULL CHECK (priority IN ('routine', 'elevated', 'urgent')),
    reason_ar   TEXT NOT NULL,
    reason_en   TEXT,
    status      TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'acknowledged', 'resolved')),
    reviewer_id TEXT,
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS observations (
    observation_id TEXT PRIMARY KEY,
    patient_id     TEXT NOT NULL REFERENCES patients(patient_id) ON DELETE CASCADE,
    test_name      TEXT NOT NULL,
    value_num      NUMERIC(10,2),
    value_text     TEXT,
    unit           TEXT NOT NULL,
    ref_min        NUMERIC(10,2),
    ref_max        NUMERIC(10,2),
    flag           TEXT CHECK (flag IN ('normal', 'low', 'high', 'critical')),
    source         TEXT NOT NULL DEFAULT 'manual',
    validated_by   TEXT,
    observed_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ====================================================================
-- SEED SPECIALTIES, BRANCHES, ENRICHED DOCTORS & DEMO USERS
-- ====================================================================

INSERT INTO specialties (specialty_id, slug, name_ar, name_en, description_ar, description_en, icon_name, display_order) VALUES
('spec_internal', 'internal-medicine', 'الباطنة العامة', 'Internal Medicine', 'تشخيص ومتابعة الأمراض المزمنة والسكري وارتفاع ضغط الدم والفحص الدوري الشامل.', 'Diagnosis and ongoing care for chronic conditions, diabetes, hypertension, and comprehensive checkups.', 'Stethoscope', 1),
('spec_cardio', 'cardiology', 'أمراض القلب والأوعية الدموية', 'Cardiology', 'رعاية صحة القلب، تخطيط القلب، متابعة ضغط الدم واضطرابات النبض.', 'Heart health, ECG assessment, blood pressure management, and arrhythmia follow-up.', 'HeartPulse', 2),
('spec_endo', 'endocrinology', 'الغدد الصماء والسكري', 'Endocrinology & Diabetes', 'علاج اضطرابات الغدة الدرقية والسكري ومقاومة الإنسولين والتوازن الهرموني.', 'Management of thyroid disorders, diabetes, insulin resistance, and hormonal balance.', 'Activity', 3),
('spec_pulmo', 'pulmonology', 'الأمراض الصدرية والتنفسية', 'Pulmonology', 'متابعة الربو الشعبي، حساسية الصدر، وأمراض الجهاز التنفسي الحادة والمزمنة.', 'Asthma, respiratory allergies, and acute or chronic pulmonary care.', 'Wind', 4),
('spec_peds', 'pediatrics', 'طب الأطفال وحديثي الولادة', 'Pediatrics', 'متابعة نمو الطفل، التطعيمات، وعلاج الأمراض الشائعة لدى الأطفال.', 'Child growth tracking, vaccinations, and pediatric primary care.', 'Baby', 5),
('spec_lab', 'clinical-pathology', 'التحاليل الطبية والمختبر', 'Clinical Laboratory', 'تحاليل الدم الشاملة، السكر التراكمي، وظائف الكلى والكبد والغدة الدرقية.', 'Comprehensive blood panels, HbA1c, kidney, liver, and thyroid function testing.', 'FlaskConical', 6)
ON CONFLICT (specialty_id) DO NOTHING;

INSERT INTO clinic_branches (branch_id, name_ar, name_en, city_ar, city_en, address_ar, address_en, phone, working_hours_ar, working_hours_en) VALUES
('branch_cairo', 'فرع مدينة نصر — القاهرة', 'Nasr City Branch — Cairo', 'القاهرة', 'Cairo', '١٤ شارع عباس العقاد، مدينة نصر، القاهرة', '14 Abbas El-Akkad St, Nasr City, Cairo', '+20224001100', 'السبت – الخميس: ٩:٠٠ صباحاً – ١٠:٠٠ مساءً', 'Sat – Thu: 9:00 AM – 10:00 PM'),
('branch_giza', 'فرع المهندسين — الجيزة', 'Mohandessin Branch — Giza', 'الجيزة', 'Giza', '٢٨ شارع جامعة الدول العربية، المهندسين، الجيزة', '28 Gameat El-Dewal St, Mohandessin, Giza', '+20233002200', 'السبت – الخميس: ١٠:٠٠ صباحاً – ٩:٠٠ مساءً', 'Sat – Thu: 10:00 AM – 9:00 PM'),
('branch_alex', 'فرع سموحة — الإسكندرية', 'Smouha Branch — Alexandria', 'الإسكندرية', 'Alexandria', '٤٥ شارع فوزي معاذ، سموحة، الإسكندرية', '45 Fawzy Moaz St, Smouha, Alexandria', '+20342003300', 'الأحد – الخميس: ١٠:٠٠ صباحاً – ٨:٠٠ مساءً', 'Sun – Thu: 10:00 AM – 8:00 PM')
ON CONFLICT (branch_id) DO NOTHING;

UPDATE doctors SET
  specialty_id = 'spec_internal',
  branch_id = 'branch_cairo',
  full_name_en = 'Dr. Tarek Mansour',
  title_ar = 'استشاري الأمراض الباطنة العامة',
  title_en = 'Consultant of Internal Medicine',
  bio_ar = 'خبرة تزيد عن ١٥ عاماً في متابعة الأمراض المزمنة كالسكري وارتفاع ضغط الدم، مع اعتماد أحدث البروتوكولات العلاجية الموثقة.',
  bio_en = 'Over 15 years of experience managing chronic conditions including diabetes and hypertension with evidence-based clinical protocols.',
  qualifications_ar = 'دكتوراه الباطنة العامة — جامعة القاهرة',
  experience_years = 15,
  consultation_fee = 400,
  rating_avg = 4.90,
  rating_count = 128
WHERE doctor_id = 'doc_003';

UPDATE doctors SET
  specialty_id = 'spec_cardio',
  branch_id = 'branch_cairo',
  full_name_en = 'Dr. Sarah El-Masry',
  title_ar = 'استشاري أمراض القلب والأوعية الدموية',
  title_en = 'Consultant Cardiologist',
  bio_ar = 'متخصصة في تشخيص ومتابعة ارتفاع ضغط الدم، قصور الشرايين التاجية، واضطرابات نظم القلب مع رعاية وقائية شاملة.',
  bio_en = 'Specialist in hypertension, coronary artery care, arrhythmia evaluation, and preventive cardiology.',
  qualifications_ar = 'ماجستير ودكتوراه أمراض القلب — جامعة عين شمس',
  experience_years = 12,
  consultation_fee = 500,
  rating_avg = 4.95,
  rating_count = 94
WHERE doctor_id = 'doc_004';

UPDATE doctors SET
  specialty_id = 'spec_endo',
  branch_id = 'branch_giza',
  full_name_en = 'Dr. Ahmed Hassan',
  title_ar = 'أخصائي أول الغدد الصماء والسكري',
  title_en = 'Senior Specialist in Endocrinology',
  bio_ar = 'متخصص في ضبط السكر التراكمي وأمراض الغدة الدرقية واضطرابات التمثيل الغذائي ببرامج متابعة دقيقة.',
  bio_en = 'Dedicated to HbA1c optimization, thyroid disorders, and metabolic health programs.',
  qualifications_ar = 'زمالة الغدد الصماء والسكري — قصر العيني',
  experience_years = 10,
  consultation_fee = 450,
  rating_avg = 4.85,
  rating_count = 76
WHERE doctor_id = 'doc_005';

INSERT INTO doctors (doctor_id, full_name, full_name_en, specialty, specialty_id, branch_id, title_ar, title_en, bio_ar, bio_en, qualifications_ar, experience_years, consultation_fee, email, phone, rating_avg, rating_count) VALUES
('doc_006', 'د. ندى عبد الرحمن', 'Dr. Nada Abdelrahman', 'الأمراض الصدرية والتنفسية', 'spec_pulmo', 'branch_alex', 'استشاري الأمراض الصدرية وحساسية الصدر', 'Consultant Pulmonologist', 'خبرة واسعة في علاج الربو الشعبي، التهابات الشعب الهوائية، واضطرابات التنفس المزمنة.', 'Extensive experience in asthma, bronchitis, and chronic respiratory care.', 'دكتوراه الأمراض الصدرية — جامعة الإسكندرية', 11, 400, 'nada@medassist.local', '+201000000004', 4.88, 63),
('doc_007', 'د. كريم فاروق', 'Dr. Karim Farouk', 'طب الأطفال وحديثي الولادة', 'spec_peds', 'branch_giza', 'استشاري طب الأطفال وحديثي الولادة', 'Consultant Pediatrician', 'متابعة شاملة لنمو الأطفال، التغذية السليمة، حساسية الأطفال، والتطعيمات الدورية.', 'Comprehensive pediatric growth, nutrition, allergy, and immunization care.', 'دكتوراه طب الأطفال — جامعة القاهرة', 14, 350, 'karim@medassist.local', '+201000000005', 4.92, 112)
ON CONFLICT (doctor_id) DO NOTHING;
