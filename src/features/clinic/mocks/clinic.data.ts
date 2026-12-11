export interface Specialty {
  specialty_id: string;
  slug: string;
  name_ar: string;
  name_en: string;
  description_ar: string;
  description_en: string;
  icon_name: string;
  doctor_count: number;
}

export interface ClinicBranch {
  branch_id: string;
  name_ar: string;
  name_en: string;
  city_ar: string;
  city_en: string;
  address_ar: string;
  address_en: string;
  phone: string;
  working_hours_ar: string;
  working_hours_en: string;
}

export interface DoctorReview {
  review_id: string;
  patient_name: string;
  rating: number;
  comment: string;
  created_at: string;
}

export interface DoctorProfile {
  doctor_id: string;
  full_name: string;
  full_name_en: string;
  specialty: string;
  specialty_id: string;
  branch_id: string;
  title_ar: string;
  title_en: string;
  bio_ar: string;
  bio_en: string;
  qualifications_ar: string;
  experience_years: number;
  consultation_fee: number;
  languages: string[];
  rating_avg: number;
  rating_count: number;
  is_accepting_bookings: boolean;
  next_available_slot: string;
  working_days_ar: string;
  reviews?: DoctorReview[];
}

export interface SafetyAlert {
  alert_id: string;
  source: string;
  patient_id: string;
  patient_name: string;
  doctor_id: string;
  priority: 'routine' | 'elevated' | 'urgent';
  reason_ar: string;
  reason_en?: string;
  status: 'open' | 'acknowledged' | 'resolved';
  created_at: string;
}

export interface SafetyRule {
  rule_id: string;
  rule_name_ar: string;
  rule_name_en: string;
  parameter: string;
  operator: 'gt' | 'lt' | 'gte' | 'lte';
  threshold: number;
  unit: string;
  priority: 'elevated' | 'urgent';
  is_active: boolean;
  reviewed_by: string;
}

export interface ReviewQueueItem {
  item_id: string;
  entity_type: string;
  entity_id: string;
  patient_id: string;
  patient_name: string;
  title_ar: string;
  preview_ar: string;
  source_label_ar: string;
  review_status: 'pending' | 'approved' | 'rejected';
  draft_available?: boolean;
  created_at: string;
}

export interface TimelineEvent {
  event_id: string;
  type: 'visit' | 'lab' | 'medication' | 'alert';
  title_ar: string;
  summary_ar: string;
  status: string;
  flag?: string;
  timestamp: string;
}

export const MOCK_SPECIALTIES: Specialty[] = [
  {
    specialty_id: 'spec_internal',
    slug: 'internal-medicine',
    name_ar: 'الباطنة العامة',
    name_en: 'Internal Medicine',
    description_ar: 'تشخيص ومتابعة الأمراض المزمنة والسكري وارتفاع ضغط الدم والفحص الدوري الشامل.',
    description_en: 'Diagnosis and ongoing care for chronic conditions, diabetes, hypertension, and checkups.',
    icon_name: 'Stethoscope',
    doctor_count: 1,
  },
  {
    specialty_id: 'spec_cardio',
    slug: 'cardiology',
    name_ar: 'أمراض القلب والأوعية الدموية',
    name_en: 'Cardiology',
    description_ar: 'رعاية صحة القلب، تخطيط القلب، متابعة ضغط الدم واضطرابات النبض.',
    description_en: 'Heart health, ECG assessment, blood pressure management, and arrhythmia follow-up.',
    icon_name: 'HeartPulse',
    doctor_count: 1,
  },
  {
    specialty_id: 'spec_endo',
    slug: 'endocrinology',
    name_ar: 'الغدد الصماء والسكري',
    name_en: 'Endocrinology & Diabetes',
    description_ar: 'علاج اضطرابات الغدة الدرقية والسكري ومقاومة الإنسولين والتوازن الهرموني.',
    description_en: 'Management of thyroid disorders, diabetes, insulin resistance, and hormonal balance.',
    icon_name: 'Activity',
    doctor_count: 1,
  },
  {
    specialty_id: 'spec_pulmo',
    slug: 'pulmonology',
    name_ar: 'الأمراض الصدرية والتنفسية',
    name_en: 'Pulmonology',
    description_ar: 'متابعة الربو الشعبي، حساسية الصدر، وأمراض الجهاز التنفسي الحادة والمزمنة.',
    description_en: 'Asthma, respiratory allergies, and acute or chronic pulmonary care.',
    icon_name: 'Wind',
    doctor_count: 1,
  },
  {
    specialty_id: 'spec_peds',
    slug: 'pediatrics',
    name_ar: 'طب الأطفال وحديثي الولادة',
    name_en: 'Pediatrics',
    description_ar: 'متابعة نمو الطفل، التطعيمات، وعلاج الأمراض الشائعة لدى الأطفال.',
    description_en: 'Child growth tracking, vaccinations, and pediatric primary care.',
    icon_name: 'Baby',
    doctor_count: 1,
  },
  {
    specialty_id: 'spec_lab',
    slug: 'clinical-pathology',
    name_ar: 'التحاليل الطبية والمختبر',
    name_en: 'Clinical Laboratory',
    description_ar: 'تحاليل الدم الشاملة، السكر التراكمي، وظائف الكلى والكبد والغدة الدرقية.',
    description_en: 'Comprehensive blood panels, HbA1c, kidney, liver, and thyroid testing.',
    icon_name: 'FlaskConical',
    doctor_count: 0,
  },
];

export const MOCK_BRANCHES: ClinicBranch[] = [
  {
    branch_id: 'branch_cairo',
    name_ar: 'فرع مدينة نصر — القاهرة',
    name_en: 'Nasr City Branch — Cairo',
    city_ar: 'القاهرة',
    city_en: 'Cairo',
    address_ar: '١٤ شارع عباس العقاد، مدينة نصر، القاهرة',
    address_en: '14 Abbas El-Akkad St, Nasr City, Cairo',
    phone: '+20224001100',
    working_hours_ar: 'السبت – الخميس: ٩:٠٠ صباحاً – ١٠:٠٠ مساءً',
    working_hours_en: 'Sat – Thu: 9:00 AM – 10:00 PM',
  },
  {
    branch_id: 'branch_giza',
    name_ar: 'فرع المهندسين — الجيزة',
    name_en: 'Mohandessin Branch — Giza',
    city_ar: 'الجيزة',
    city_en: 'Giza',
    address_ar: '٢٨ شارع جامعة الدول العربية، المهندسين، الجيزة',
    address_en: '28 Gameat El-Dewal St, Mohandessin, Giza',
    phone: '+20233002200',
    working_hours_ar: 'السبت – الخميس: ١٠:٠٠ صباحاً – ٩:٠٠ مساءً',
    working_hours_en: 'Sat – Thu: 10:00 AM – 9:00 PM',
  },
  {
    branch_id: 'branch_alex',
    name_ar: 'فرع سموحة — الإسكندرية',
    name_en: 'Smouha Branch — Alexandria',
    city_ar: 'الإسكندرية',
    city_en: 'Alexandria',
    address_ar: '٤٥ شارع فوزي معاذ، سموحة، الإسكندرية',
    address_en: '45 Fawzy Moaz St, Smouha, Alexandria',
    phone: '+20342003300',
    working_hours_ar: 'الأحد – الخميس: ١٠:٠٠ صباحاً – ٨:٠٠ مساءً',
    working_hours_en: 'Sun – Thu: 10:00 AM – 8:00 PM',
  },
];

export const MOCK_DOCTORS_FULL: DoctorProfile[] = [
  {
    doctor_id: 'doc_003',
    full_name: 'د. طارق منصور',
    full_name_en: 'Dr. Tarek Mansour',
    specialty: 'الباطنة العامة',
    specialty_id: 'spec_internal',
    branch_id: 'branch_cairo',
    title_ar: 'استشاري الأمراض الباطنة العامة',
    title_en: 'Consultant of Internal Medicine',
    bio_ar: 'خبرة تزيد عن ١٥ عاماً في متابعة الأمراض المزمنة كالسكري وارتفاع ضغط الدم، مع اعتماد أحدث البروتوكولات العلاجية الموثقة.',
    bio_en: 'Over 15 years of experience managing chronic conditions including diabetes and hypertension.',
    qualifications_ar: 'دكتوراه الباطنة العامة — جامعة القاهرة',
    experience_years: 15,
    consultation_fee: 400,
    languages: ['ar', 'en'],
    rating_avg: 4.9,
    rating_count: 128,
    is_accepting_bookings: true,
    next_available_slot: 'اليوم • ٠٤:٠٠ م',
    working_days_ar: 'السبت، الإثنين، الأربعاء',
    reviews: [
      {
        review_id: 'rev_001',
        patient_name: 'أحمد م.',
        rating: 5,
        comment: 'دكتور مستمع جيد جداً، يشرح الخطة العلاجية بوضوح وتفصيل.',
        created_at: '2026-11-05T14:00:00+02:00',
      },
      {
        review_id: 'rev_002',
        patient_name: 'فاطمة ع.',
        rating: 5,
        comment: 'متابعة ممتازة لحالة السكري والضغط والالتزام بالمواعيد.',
        created_at: '2026-11-01T11:30:00+02:00',
      },
    ],
  },
  {
    doctor_id: 'doc_004',
    full_name: 'د. سارة المصري',
    full_name_en: 'Dr. Sarah El-Masry',
    specialty: 'أمراض القلب والأوعية الدموية',
    specialty_id: 'spec_cardio',
    branch_id: 'branch_cairo',
    title_ar: 'استشاري أمراض القلب والأوعية الدموية',
    title_en: 'Consultant Cardiologist',
    bio_ar: 'متخصصة في تشخيص ومتابعة ارتفاع ضغط الدم، قصور الشرايين التاجية، واضطرابات نظم القلب مع رعاية وقائية شاملة.',
    bio_en: 'Specialist in hypertension, coronary artery care, and preventive cardiology.',
    qualifications_ar: 'ماجستير ودكتوراه أمراض القلب — جامعة عين شمس',
    experience_years: 12,
    consultation_fee: 500,
    languages: ['ar', 'en'],
    rating_avg: 4.95,
    rating_count: 94,
    is_accepting_bookings: true,
    next_available_slot: 'غداً • ١٠:٠٠ ص',
    working_days_ar: 'الأحد، الثلاثاء، الخميس',
    reviews: [
      {
        review_id: 'rev_003',
        patient_name: 'محمود س.',
        rating: 5,
        comment: 'اهتمام كبير بأدق التفاصيل وشرح مبسط لنتائج الفحوصات.',
        created_at: '2026-11-03T16:15:00+02:00',
      },
    ],
  },
  {
    doctor_id: 'doc_005',
    full_name: 'د. أحمد حسن',
    full_name_en: 'Dr. Ahmed Hassan',
    specialty: 'الغدد الصماء والسكري',
    specialty_id: 'spec_endo',
    branch_id: 'branch_giza',
    title_ar: 'أخصائي أول الغدد الصماء والسكري',
    title_en: 'Senior Specialist in Endocrinology',
    bio_ar: 'متخصص في ضبط السكر التراكمي وأمراض الغدة الدرقية واضطرابات التمثيل الغذائي ببرامج متابعة دقيقة.',
    bio_en: 'Dedicated to HbA1c optimization, thyroid disorders, and metabolic health.',
    qualifications_ar: 'زمالة الغدد الصماء والسكري — قصر العيني',
    experience_years: 10,
    consultation_fee: 450,
    languages: ['ar', 'en'],
    rating_avg: 4.85,
    rating_count: 76,
    is_accepting_bookings: true,
    next_available_slot: 'غداً • ٠٣:٠٠ م',
    working_days_ar: 'السبت، الأحد، الأربعاء',
    reviews: [],
  },
  {
    doctor_id: 'doc_006',
    full_name: 'د. ندى عبد الرحمن',
    full_name_en: 'Dr. Nada Abdelrahman',
    specialty: 'الأمراض الصدرية والتنفسية',
    specialty_id: 'spec_pulmo',
    branch_id: 'branch_alex',
    title_ar: 'استشاري الأمراض الصدرية وحساسية الصدر',
    title_en: 'Consultant Pulmonologist',
    bio_ar: 'خبرة واسعة في علاج الربو الشعبي، التهابات الشعب الهوائية، واضطرابات التنفس المزمنة.',
    bio_en: 'Extensive experience in asthma, bronchitis, and chronic respiratory care.',
    qualifications_ar: 'دكتوراه الأمراض الصدرية — جامعة الإسكندرية',
    experience_years: 11,
    consultation_fee: 400,
    languages: ['ar', 'en'],
    rating_avg: 4.88,
    rating_count: 63,
    is_accepting_bookings: true,
    next_available_slot: 'الأربعاء • ١١:٣٠ ص',
    working_days_ar: 'الأحد، الثلاثاء، الأربعاء',
    reviews: [],
  },
  {
    doctor_id: 'doc_007',
    full_name: 'د. كريم فاروق',
    full_name_en: 'Dr. Karim Farouk',
    specialty: 'طب الأطفال وحديثي الولادة',
    specialty_id: 'spec_peds',
    branch_id: 'branch_giza',
    title_ar: 'استشاري طب الأطفال وحديثي الولادة',
    title_en: 'Consultant Pediatrician',
    bio_ar: 'متابعة شاملة لنمو الأطفال، التغذية السليمة، حساسية الأطفال، والتطعيمات الدورية.',
    bio_en: 'Comprehensive pediatric growth, nutrition, allergy, and immunization care.',
    qualifications_ar: 'دكتوراه طب الأطفال — جامعة القاهرة',
    experience_years: 14,
    consultation_fee: 350,
    languages: ['ar'],
    rating_avg: 4.92,
    rating_count: 112,
    is_accepting_bookings: true,
    next_available_slot: 'اليوم • ٠٦:٠٠ م',
    working_days_ar: 'السبت، الإثنين، الخميس',
    reviews: [],
  },
];

export const MOCK_ALERTS: SafetyAlert[] = [
  {
    alert_id: 'alt_001',
    source: 'follow-up-automation',
    patient_id: 'pat_003',
    patient_name: 'خالد محمود التجريبي',
    doctor_id: 'doc_003',
    priority: 'urgent',
    reason_ar: 'تنبيه مولد بالذكاء الاصطناعي يتطلب مراجعة الطبيب: ضيق في التنفس مع ألم بالصدر أثناء المتابعة.',
    reason_en: 'AI-generated flag, clinician review required: Shortness of breath with chest discomfort.',
    status: 'open',
    created_at: '2026-11-16T08:30:00+02:00',
  },
  {
    alert_id: 'alt_002',
    source: 'safety-flag-detection',
    patient_id: 'pat_002',
    patient_name: 'مريم حسن التجريبية',
    doctor_id: 'doc_003',
    priority: 'elevated',
    reason_ar: 'تنبيه مولد بالذكاء الاصطناعي يتطلب مراجعة الطبيب: ارتفاع في تحليل TSH عن النطاق المرجعي.',
    reason_en: 'AI-generated flag, clinician review required: Elevated TSH above reference range.',
    status: 'open',
    created_at: '2026-11-15T16:15:00+02:00',
  },
];

export const MOCK_RULES: SafetyRule[] = [
  {
    rule_id: 'rule_spo2_low',
    rule_name_ar: 'انخفاض تشبع الأكسجين (SpO2)',
    rule_name_en: 'Low Oxygen Saturation (SpO2)',
    parameter: 'spo2',
    operator: 'lt',
    threshold: 92,
    unit: '%',
    priority: 'urgent',
    is_active: true,
    reviewed_by: 'doc_003',
  },
  {
    rule_id: 'rule_bp_sys_high',
    rule_name_ar: 'ارتفاع ضغط الدم الانقباضي الحاد',
    rule_name_en: 'Severe Systolic Hypertension',
    parameter: 'systolic_bp',
    operator: 'gte',
    threshold: 180,
    unit: 'mmHg',
    priority: 'urgent',
    is_active: true,
    reviewed_by: 'doc_004',
  },
  {
    rule_id: 'rule_hr_high',
    rule_name_ar: 'تسارع نبضات القلب',
    rule_name_en: 'Elevated Heart Rate',
    parameter: 'heart_rate',
    operator: 'gt',
    threshold: 115,
    unit: 'bpm',
    priority: 'elevated',
    is_active: true,
    reviewed_by: 'doc_004',
  },
  {
    rule_id: 'rule_temp_high',
    rule_name_ar: 'ارتفاع درجة الحرارة',
    rule_name_en: 'High Fever',
    parameter: 'temperature',
    operator: 'gte',
    threshold: 38.5,
    unit: '°C',
    priority: 'elevated',
    is_active: true,
    reviewed_by: 'doc_003',
  },
];

export const MOCK_REVIEW_QUEUE: ReviewQueueItem[] = [
  {
    item_id: 'revq_001',
    entity_type: 'patient_summary',
    entity_id: 'sum_pat_002_en',
    patient_id: 'pat_002',
    patient_name: 'مريم حسن التجريبية',
    title_ar: 'ملخص السجل الطبي — مريم حسن',
    preview_ar: 'المريضة تعاني من قصور الغدة الدرقية وتتناول Levothyroxine Sodium بجرعة 50 ميكروجرام يومياً.',
    source_label_ar: 'الذكاء الاصطناعي السريري',
    review_status: 'pending',
    created_at: '2026-11-10T09:15:00+02:00',
  },
  {
    item_id: 'revq_002',
    entity_type: 'lab_explanation',
    entity_id: 'lab_exp_001',
    patient_id: 'pat_001',
    patient_name: 'أحمد محمد التجريبي',
    title_ar: 'شرح تحليل السكر التراكمي HbA1c (6.8%)',
    preview_ar: 'تشير نتيجة HbA1c البالغة 6.8% إلى متوسط سكر الدم خلال آخر 3 أشهر، وهو قريب من النطاق المستهدف لمرضى السكري.',
    source_label_ar: 'مبني على إرشادات ADA 2025',
    review_status: 'pending',
    created_at: '2026-11-15T12:00:00+02:00',
  },
  {
    item_id: 'revq_003',
    entity_type: 'clinical_note',
    entity_id: 'note_001',
    patient_id: 'pat_003',
    patient_name: 'خالد محمود التجريبي',
    title_ar: 'مسودة ملاحظة سريرية (SOAP) — متابعة الربو',
    preview_ar: 'الشكوى: ضيق تنفس موسمي خفيف. الخطة المقترحة: الاستمرار على Salbutamol Inhaler عند اللزوم ومراجعة الطبيب.',
    source_label_ar: 'إملاء صوتي منظم',
    review_status: 'pending',
    created_at: '2026-11-16T09:00:00+02:00',
  },
];

export const MOCK_TIMELINE_EVENTS: TimelineEvent[] = [
  {
    event_id: 'visit_0042',
    type: 'visit',
    title_ar: 'متابعة ربع سنوية للسكري وضغط الدم',
    summary_ar: 'قراءات السكر الصائم مستقرة وضغط الدم 125/80 مم زئبق. الاستمرار على Metformin HCl و Lisinopril.',
    status: 'approved',
    timestamp: '2026-11-04T10:00:00+02:00',
  },
  {
    event_id: 'obs_001',
    type: 'lab',
    title_ar: 'السكر التراكمي HbA1c: 6.8 %',
    summary_ar: 'النطاق المرجعي: 4.0 – 5.6 % (معتمد من الطبيب)',
    status: 'approved',
    flag: 'high',
    timestamp: '2026-11-04T09:30:00+02:00',
  },
  {
    event_id: 'med_metformin',
    type: 'medication',
    title_ar: 'دواء: Metformin HCl (500 مليجرام)',
    summary_ar: 'مرتين يومياً مع الوجبات لتقليل اضطرابات المعدة.',
    status: 'approved',
    timestamp: '2026-10-01T09:00:00+02:00',
  },
];
