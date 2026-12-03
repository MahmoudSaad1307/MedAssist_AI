import type { FollowupCheckin, DoctorFollowupItem } from '../models/followup';

export const INITIAL_FOLLOWUP_CHECKIN: FollowupCheckin = {
  followup_id: 'fu_0001',
  visit_id: 'visit_0042',
  status: 'pending',
  questions: [
    {
      question_id: 'q1',
      text: 'كيف تشعر اليوم مقارنة بزيارتك الأخيرة للعيادة؟',
      type: 'choice',
      choices: [
        { value: 'better', label: 'تحسن ملحوظ' },
        { value: 'same', label: 'نفس الحالة' },
        { value: 'worse', label: 'أسوأ من قبل' },
      ],
    },
    {
      question_id: 'q2',
      text: 'هل ظهرت لديك أي أعراض جديدة أو مستمرة بعد تناول دواء Metformin HCl؟',
      type: 'free',
    },
  ],
  // A week to answer, counted from when the sample data loads, so the sample check-in never looks overdue.
  expires_at: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
};

export const INITIAL_DOCTOR_FOLLOWUPS: DoctorFollowupItem[] = [
  {
    followup_id: 'fu_0001',
    patient_id: 'pat_001',
    patient_name: 'أحمد محمد التجريبي',
    answered_at: '2026-11-05T09:12:00+02:00',
    trend: 'worsening',
    flagged: true,
    flag_reason: 'أبلغ المريض عن زيادة الأعراض وتكرار الألم ليلاً',
    ai_summary: 'أفاد المريض بتفاقم الأعراض واستمرار الألم ليلاً رغم الالتزام بدواء Metformin HCl.',
    approval_status: 'draft',
  },
  {
    followup_id: 'fu_0002',
    patient_id: 'pat_002',
    patient_name: 'مريم حسن التجريبية',
    answered_at: '2026-11-05T08:30:00+02:00',
    trend: 'improving',
    flagged: false,
    flag_reason: null,
    ai_summary: 'أبلغت المريضة عن تحسن واضح في الأعراض واستقرار الاستجابة لدواء Levothyroxine Sodium.',
    approval_status: 'approved',
  },
  {
    followup_id: 'fu_0003',
    patient_id: 'pat_003',
    patient_name: 'خالد محمود التجريبي',
    answered_at: '2026-11-04T16:45:00+02:00',
    trend: 'same',
    flagged: false,
    flag_reason: null,
    ai_summary: 'أفاد المريض باستقرار الأعراض التنفسية واستخدام Salbutamol Inhaler عند الحاجة فقط.',
    approval_status: 'draft',
  },
  {
    followup_id: 'fu_0004',
    patient_id: 'pat_004',
    patient_name: 'سلمى إبراهيم التجريبية',
    answered_at: '2026-11-04T14:10:00+02:00',
    trend: 'worsening',
    flagged: true,
    flag_reason: 'ارتفاع درجة الألم واستمرار السعال الليلي',
    ai_summary: 'أبلغت المريضة عن انزعاج ليلي يؤثر على جودة النوم ويتطلب مراجعة الطبيب.',
    approval_status: 'draft',
  },
];

