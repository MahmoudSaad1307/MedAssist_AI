import type { ReminderItem, ReminderPreferences } from '../models/reminder';

export const INITIAL_REMINDER_PREFERENCES: Record<string, ReminderPreferences> = {
  pat_001: {
    patient_id: 'pat_001',
    format: 'visual',
    times: ['08:00', '20:00'],
    language: 'ar',
    updated_at: '2026-11-04T10:00:00+02:00',
  },
};

export const INITIAL_REMINDERS: ReminderItem[] = [
  {
    reminder_id: 'rem_0001',
    type: 'medication',
    source_id: null,
    format: 'audio',
    scheduled_at: '2026-11-04T20:00:00+02:00',
    status: 'pending',
    lock_screen_text: 'لديك تذكير مجدول في تطبيق MedAssist',
    title: 'موعد جرعة الدواء المسائية',
    body_text: 'تناول قرص Metformin HCl بجرعة 500 مليجرام مع الطعام وكوب من الماء',
    icon: 'pill',
    audio: {
      url: 'http://localhost:8000/audio/rem_0001.wav',
      transcript:
        'حان الآن موعد جرعتك المسائية. يرجى تناول قرص Metformin HCl (ميتفورمين هيدروكلوريد) بجرعة 500 مليجرام مع الطعام وكوب من الماء.',
    },
    actions: ['taken', 'snooze'],
  },
  {
    reminder_id: 'rem_0002',
    type: 'appointment',
    source_id: 'apt_0001',
    format: 'visual',
    scheduled_at: '2026-11-05T09:00:00+02:00',
    status: 'pending',
    lock_screen_text: 'لديك موعد طبي قادم غداً',
    title: 'موعد متابعة مع د. سارة التجريبية',
    body_text: 'متابعة أمراض القلب الساعة 10:00 صباحاً. يرجى الحضور قبل الموعد بـ 15 دقيقة.',
    icon: 'heart',
    audio: null,
    actions: ['confirm', 'dismiss'],
  },
  {
    reminder_id: 'rem_0003',
    type: 'followup',
    source_id: 'fu_0001', // the sample check-in
    format: 'text',
    scheduled_at: '2026-11-05T14:00:00+02:00',
    status: 'pending',
    lock_screen_text: 'استبيان المتابعة بعد الزيارة جاهز الآن',
    title: 'فحص الأعراض بعد الاستشارة الطبية',
    body_text: 'يرجى الإجابة عن سؤالين قصيرين حول تطور حالتك الصحية بعد الزيارة.',
    icon: 'clipboard',
    audio: null,
    actions: ['dismiss'],
  },
  {
    reminder_id: 'rem_0004',
    type: 'medication',
    source_id: null,
    format: 'visual',
    scheduled_at: '2026-11-04T08:00:00+02:00',
    status: 'acknowledged',
    lock_screen_text: 'تذكير مجدول لجرعة الدواء الصباحية',
    title: 'جرعة ضغط الدم الصباحية',
    body_text: 'تناول قرص Amlodipine بجرعة 5 مليجرام قبل وجبة الإفطار.',
    icon: 'pill',
    audio: null,
    actions: [],
  },
  {
    reminder_id: 'rem_0005',
    type: 'general',
    source_id: null,
    format: 'text',
    scheduled_at: '2026-11-03T18:00:00+02:00',
    status: 'dismissed',
    lock_screen_text: 'تنبيه من العيادة بخصوص التحاليل الطبية',
    title: 'تذكير الصيام للتحليل المخبري',
    body_text: 'تذكّر الصيام لمدة 8 ساعات قبل إجراء تحليل الدم صباح الغد.',
    icon: 'calendar',
    audio: null,
    actions: [],
  },
];

