import type {
  PatientDetail,
  PatientSummary,
} from '../models/patient';

export const INITIAL_PATIENTS: PatientDetail[] = [
  {
    patient_id: 'pat_001',
    full_name: 'أحمد محمد التجريبي',
    date_of_birth: '1980-05-15',
    gender: 'male',
    phone: '+201001234567',
    email: 'patient1@synthetic.local',
    language: 'ar',
    address: 'القاهرة، مصر',
    created_at: '2026-11-04T10:00:00+02:00',
    updated_at: '2026-11-04T10:00:00+02:00',
    medical_history: [
      {
        condition: 'السكري من النوع الثاني',
        diagnosed_on: '2018-01-01',
        status: 'managed',
        notes: 'الحالة مستقرة مع الالتزام بالأدوية الفموية وتعديل نمط الحياة الغذائي.',
      },
      {
        condition: 'ارتفاع ضغط الدم الأساسي',
        diagnosed_on: '2020-06-15',
        status: 'managed',
        notes: 'ضغط الدم تحت السيطرة العلاجية مع المتابعة الدورية.',
      },
    ],
    medications: [
      {
        name: 'Metformin HCl',
        dose: '500 مليجرام',
        frequency: 'مرتين يومياً',
        since: '2018-02-01',
        instructions: 'يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مع وجبتي الإفطار والعشاء لتقليل اضطرابات المعدة.',
      },
      {
        name: 'Lisinopril',
        dose: '10 مليجرام',
        frequency: 'مرة واحدة يومياً',
        since: '2020-07-01',
        instructions: 'يُؤخذ دواء Lisinopril بجرعة 10 مليجرام صباحاً كل يوم مع كوب من الماء.',
      },
    ],
    visits: [
      {
        visit_id: 'visit_0042',
        doctor_id: 'doc_003',
        visited_at: '2026-11-04T10:00:00+02:00',
        reason: 'متابعة ربع سنوية للسكري وضغط الدم',
        summary_text:
          'قراءات السكر الصائم مستقرة وضغط الدم 125/80 مم زئبق. يُنصح بالاستمرار على دواء Metformin HCl و Lisinopril بنفس الجرعات.',
        approval_status: 'approved',
      },
    ],
    latest_summary: null,
  },
  {
    patient_id: 'pat_002',
    full_name: 'مريم حسن التجريبية',
    date_of_birth: '1992-11-22',
    gender: 'female',
    phone: '+201009876543',
    email: 'patient2@synthetic.local',
    language: 'ar',
    address: 'الجيزة، مصر',
    created_at: '2026-11-04T10:15:00+02:00',
    updated_at: '2026-11-04T10:15:00+02:00',
    medical_history: [
      {
        condition: 'قصور الغدة الدرقية',
        diagnosed_on: '2021-03-10',
        status: 'managed',
        notes: 'يتطلب متابعة دورية لتحليل وظائف الغدة الدرقية TSH كل 6 أشهر.',
      },
    ],
    medications: [
      {
        name: 'Levothyroxine Sodium',
        dose: '50 ميكروجرام',
        frequency: 'مرة واحدة يومياً',
        since: '2021-04-01',
        instructions: 'يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام على معدة فارغة قبل الإفطار بـ 30 دقيقة.',
      },
    ],
    visits: [
      {
        visit_id: 'visit_0049',
        doctor_id: 'doc_003',
        visited_at: '2026-11-08T11:30:00+02:00',
        reason: 'فحص دوري لوظائف الغدة الدرقية',
        summary_text:
          'مستوى TSH ضمن النطاق المستهدف مع تحسن في النشاط العام. الاستمرار على جرعة Levothyroxine Sodium اليومية.',
        approval_status: 'draft',
      },
    ],
    latest_summary: null,
  },
  {
    patient_id: 'pat_003',
    full_name: 'خالد محمود التجريبي',
    date_of_birth: '1975-03-08',
    gender: 'male',
    phone: '+201005551234',
    email: 'patient3@synthetic.local',
    language: 'ar',
    address: 'الإسكندرية، مصر',
    created_at: '2026-11-04T10:30:00+02:00',
    updated_at: '2026-11-04T10:30:00+02:00',
    medical_history: [
      {
        condition: 'الربو الشعبي المزمن',
        diagnosed_on: '2015-08-12',
        status: 'active',
        notes: 'نوبات موسمية خفيفة تزداد عند التعرض للأتربة أو الغبار.',
      },
    ],
    medications: [
      {
        name: 'Salbutamol Inhaler',
        dose: '100 ميكروجرام/بخة',
        frequency: 'عند اللزوم',
        since: '2015-09-01',
        instructions: 'استخدم بخاخ Salbutamol Inhaler بجرعة بخة إلى بختين عند الشعور بضيق حاد في التنفس.',
      },
    ],
    visits: [],
    latest_summary: null,
  },
];

export const INITIAL_SUMMARIES: Record<string, PatientSummary> = {
  sum_pat_001_ar: {
    summary_id: 'sum_pat_001_ar',
    patient_id: 'pat_001',
    language: 'ar',
    summary:
      'ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، وكلاهما مستقر مع الاستمرار على Metformin HCl و Lisinopril. هذا الملخص للتوضيح فقط ولا يعد تشخيصاً طبياً جديداً.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'السكري من النوع الثاني منذ عام 2018 وارتفاع ضغط الدم الأساسي منذ عام 2020.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً.',
      },
      {
        heading: 'ملاحظات آخر زيارة',
        text: 'قراءات السكر الصائم وضغط الدم مستقرة، مع التوصية بالاستمرار على نفس الخطة الدوائية.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-04T11:00:00+02:00',
    created_at: '2026-11-04T10:30:00+02:00',
  },
  sum_pat_001_en: {
    summary_id: 'sum_pat_001_en',
    patient_id: 'pat_001',
    language: 'en',
    summary:
      'ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، مع الاستمرار على Metformin HCl و Lisinopril تحت إشراف الطبيب.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'السكري من النوع الثاني وارتفاع ضغط الدم الأساسي في حالة مستقرة.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً.',
      },
      {
        heading: 'ملاحظات آخر زيارة',
        text: 'مستوى السكر الصائم وضغط الدم في نطاق مستقر مع الالتزام بالعلاج.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-04T11:00:00+02:00',
    created_at: '2026-11-04T10:30:00+02:00',
  },
  sum_pat_002_en: {
    summary_id: 'sum_pat_002_en',
    patient_id: 'pat_002',
    language: 'en',
    summary:
      'ملخص السجل الطبي المبسط: المريضة تعاني من قصور الغدة الدرقية منذ عام 2021 وتتناول دواء Levothyroxine Sodium يومياً. هذه المسودة بانتظار مراجعة واعتماد الطبيب.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'قصور الغدة الدرقية منذ مارس 2021 مع متابعة دورية لتحليل TSH كل 6 أشهر.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام مرة واحدة يومياً على معدة فارغة قبل الإفطار بـ 30 دقيقة.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'draft',
    reviewed_by: null,
    reviewed_at: null,
    created_at: '2026-11-10T09:15:00+02:00',
  },
  sum_pat_002_ar: {
    summary_id: 'sum_pat_002_ar',
    patient_id: 'pat_002',
    language: 'ar',
    summary:
      'ملخص السجل الطبي المبسط: المريضة تعاني من قصور الغدة الدرقية منذ عام 2021 وتتناول Levothyroxine Sodium يومياً. هذه المسودة بانتظار مراجعة واعتماد الطبيب قبل إتاحتها للمريضة.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'قصور الغدة الدرقية منذ مارس 2021 مع متابعة دورية لتحليل TSH كل 6 أشهر.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام مرة واحدة يومياً على معدة فارغة قبل الإفطار بـ 30 دقيقة.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'draft',
    reviewed_by: null,
    reviewed_at: null,
    created_at: '2026-11-10T09:15:00+02:00',
  },
  sum_pat_003_ar: {
    summary_id: 'sum_pat_003_ar',
    patient_id: 'pat_003',
    language: 'ar',
    summary:
      'ملخص السجل الطبي المبسط: المريض يعاني من الربو الشعبي الموسمي ويستخدم بخاخ Salbutamol Inhaler عند اللزوم. الملخص معتمد من الطبيب المعالج.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'الربو الشعبي المزمن منذ أغسطس 2015 مع نوبات موسمية عند التعرض للغبار.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'يُستخدم بخاخ Salbutamol Inhaler بجرعة 100 ميكروجرام، بخة إلى بختين عند الشعور بضيق التنفس.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-05T14:00:00+02:00',
    created_at: '2026-11-05T13:30:00+02:00',
  },
  sum_pat_003_en: {
    summary_id: 'sum_pat_003_en',
    patient_id: 'pat_003',
    language: 'en',
    summary:
      'ملخص السجل الطبي المبسط: المريض يعاني من الربو الشعبي الموسمي ويستخدم بخاخ Salbutamol Inhaler عند اللزوم.',
    sections: [
      {
        heading: 'الحالات الطبية المسجلة',
        text: 'الربو الشعبي المزمن منذ أغسطس 2015 مع نوبات موسمية عند التعرض للغبار.',
      },
      {
        heading: 'الأدوية الحالية',
        text: 'يُستخدم بخاخ Salbutamol Inhaler بجرعة 100 ميكروجرام، بخة إلى بختين عند الشعور بضيق في التنفس.',
      },
    ],
    model: 'qwen2.5:7b',
    prompt_version: 'summary_v1',
    approval_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-05T14:00:00+02:00',
    created_at: '2026-11-05T13:30:00+02:00',
  },
};

