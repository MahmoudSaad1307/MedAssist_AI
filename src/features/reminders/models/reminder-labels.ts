import type { ReminderFormat, ReminderType } from './reminder';

/**
 * A reminder's status in Arabic, for the shared status badge (it only has English words). Undefined on the English
 * page, so the badge keeps its own English. "Taken" and "Confirm" answers make a reminder "acknowledged" (contract M10).
 */
const STATUS_AR: Record<string, string> = {
  pending: 'مجدول',
  sent: 'تم الإرسال',
  acknowledged: 'تم الرد',
  snoozed: 'مؤجل',
  dismissed: 'متجاهل',
};

export function reminderStatusLabel(status: string, isAr: boolean): string | undefined {
  return isAr ? STATUS_AR[status] : undefined;
}

const TYPE_LABELS: Record<ReminderType, { en: string; ar: string }> = {
  medication: { en: 'Medication', ar: 'دواء' },
  appointment: { en: 'Appointment', ar: 'موعد' },
  followup: { en: 'Follow-up', ar: 'متابعة' },
  general: { en: 'General', ar: 'عام' },
};

/** The kind of reminder in words, instead of the contract's value ("followup"). */
export function reminderTypeLabel(type: ReminderType, isAr: boolean): string {
  const label = TYPE_LABELS[type];
  return label ? (isAr ? label.ar : label.en) : type;
}

const FORMAT_LABELS: Record<ReminderFormat, { en: string; ar: string }> = {
  text: { en: 'Text card', ar: 'بطاقة نصية' },
  visual: { en: 'Visual card', ar: 'بطاقة بصرية' },
  audio: { en: 'Audio', ar: 'تسجيل صوتي' },
};

/** The reminder format in words, as the preferences page names it. */
export function reminderFormatLabel(format: ReminderFormat, isAr: boolean): string {
  const label = FORMAT_LABELS[format];
  return label ? (isAr ? label.ar : label.en) : format;
}

/** The language of the reminders' text and voice, in words. */
export function reminderLanguageLabel(language: 'ar' | 'en', isAr: boolean): string {
  if (language === 'ar') return isAr ? 'العربية' : 'Arabic';
  return isAr ? 'الإنجليزية' : 'English';
}
