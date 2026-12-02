import { ApiError } from '@/core/api/api-error';
import type { ParseIntentResponse } from './appointment';
import { BOOKING_DOCTORS } from './doctor-directory';

/** M1 accepts at most 300 characters (api-contract.md, M1 `text`). */
export const MAX_REQUEST_CHARS = 300;

export type ChatLanguage = 'en' | 'ar';

/**
 * What step 1 asks when the request leaves something out: when at all (M1 found no day and no time), which day, what
 * time of day, or which doctor or specialty. The page writes the questions, because M1 can't send one back (the
 * contract has no field for it), and M1 reads the answers.
 */
export type FollowUp = 'when' | 'day' | 'time' | 'doctor';

interface Words {
  en: string;
  ar: string;
}

export interface QuickReply extends Words {
  /** "Any day / time / doctor is fine": keep what M1 already understood instead of asking M1 again. */
  keep?: boolean;
}

interface FollowUpWords {
  question: Words;
  /** Said instead of the question when the answer still had no day or time in it. */
  again?: Words;
  /** Written before the answer in the request M1 reads, so "10" is read as a day or as a time. */
  label: Words;
  quickReplies: QuickReply[];
}

/** The clinic's specialties, once each, in the directory's order (the same names M1 sends back). */
const SPECIALTY_REPLIES: QuickReply[] = [
  ...new Map(
    BOOKING_DOCTORS.map((doctor) => [
      doctor.specialty_en,
      { en: doctor.specialty_en, ar: doctor.specialty_ar },
    ])
  ).values(),
];

export const FOLLOW_UPS: Record<FollowUp, FollowUpWords> = {
  when: {
    question: {
      en: 'When would you like to come? Tell me a day, a time or both, like "tomorrow morning" or "Sunday at 5 pm".',
      ar: 'متى تحب أن تحضر؟ اكتب يومًا أو وقتًا أو الاثنين، مثل "غدًا صباحًا" أو "الأحد الساعة 5 مساءً".',
    },
    again: {
      en: 'Sorry, I still couldn\'t find a day or a time. Try something like "tomorrow morning" or "next Sunday".',
      ar: 'عذرًا، لم أجد يومًا أو وقتًا بعد. جرّب مثلًا "غدًا صباحًا" أو "الأحد القادم".',
    },
    label: { en: 'When:', ar: 'الموعد:' },
    quickReplies: [
      { en: 'Tomorrow morning', ar: 'غدًا صباحًا' },
      { en: 'Next week', ar: 'الأسبوع القادم' },
      { en: 'As soon as possible', ar: 'في أقرب وقت' },
    ],
  },
  day: {
    question: {
      en: 'Which day would you like to come? Say a day, a date or a week, like "Sunday", "the 10th" or "next week".',
      ar: 'في أي يوم تحب أن تحضر؟ اذكر يومًا أو تاريخًا أو أسبوعًا، مثل "الأحد" أو "يوم 10" أو "الأسبوع القادم".',
    },
    label: { en: 'Visit day:', ar: 'يوم الزيارة:' },
    quickReplies: [
      { en: 'Tomorrow', ar: 'غدًا' },
      { en: 'Next week', ar: 'الأسبوع القادم' },
      { en: 'Any day is fine', ar: 'أي يوم يناسبني', keep: true },
    ],
  },
  time: {
    question: {
      en: 'What time of day suits you? Pick one below or type a time, like "after 5 pm".',
      ar: 'أي وقت من اليوم يناسبك؟ اختر من الأسفل أو اكتب وقتًا، مثل "بعد الساعة 5 مساءً".',
    },
    label: { en: 'Visit time:', ar: 'وقت الزيارة:' },
    quickReplies: [
      { en: 'Morning', ar: 'الصباح' },
      { en: 'Afternoon', ar: 'بعد الظهر' },
      { en: 'Evening', ar: 'المساء' },
      { en: 'Any time is fine', ar: 'أي وقت يناسبني', keep: true },
    ],
  },
  doctor: {
    question: {
      en: 'Which doctor or specialty would you like? Pick a specialty below or type a doctor\'s name, like "Dr. Sarah".',
      ar: 'أي طبيب أو تخصص تفضّل؟ اختر تخصصًا من الأسفل أو اكتب اسم الطبيب، مثل "د. سارة".',
    },
    label: { en: 'Doctor or specialty:', ar: 'الطبيب أو التخصص:' },
    quickReplies: [
      ...SPECIALTY_REPLIES,
      { en: 'Any doctor is fine', ar: 'أي طبيب يناسبني', keep: true },
    ],
  },
};

/**
 * M1 found no day, date or week in the request, so it searches any of the next 7 days. The contract has no field for
 * that, so Mazen's service starts the summary with "Any day:" / "أي يوم:" (mazen/app/appointment_automation.py,
 * describe_request) and the page reads it, like the exact time in best-slots.ts.
 */
export function noDayGiven(summaryText: string): boolean {
  const start = summaryText.trimStart();
  return start.startsWith('Any day:') || start.startsWith('أي يوم:');
}

/**
 * The next question, or null when step 2 can show the request. `result` is null when M1 found no day and no time at
 * all (INTENT_NOT_UNDERSTOOD). The day, the time and the doctor are each asked once, so "Any … is fine" ends the
 * asking. `asked` also holds what the page already knows, like a doctor chosen by the booking link.
 */
export function nextFollowUp(
  result: ParseIntentResponse | null,
  asked: ReadonlySet<FollowUp>
): FollowUp | null {
  if (!result) return 'when';
  const { time_of_day, doctor_id, specialty } = result.intent;
  if (noDayGiven(result.summary_text) && !asked.has('day')) return 'day';
  if (time_of_day === 'any' && !asked.has('time')) return 'time';
  // The contract's own fields: null when the patient named no doctor and no specialty (or one we don't have).
  if (!doctor_id && !specialty && !asked.has('doctor')) return 'doctor';
  return null;
}

function withLabel(requestText: string, question: FollowUp, language: ChatLanguage): string {
  const said = requestText.trim();
  const joiner = /[.!?؟]$/.test(said) ? ' ' : '. ';
  return `${said}${joiner}${FOLLOW_UPS[question].label[language]} `;
}

/** How long the answer may be, so the whole request stays within M1's 300 characters. */
export function answerRoom(
  requestText: string,
  question: FollowUp,
  language: ChatLanguage
): number {
  return Math.max(0, MAX_REQUEST_CHARS - withLabel(requestText, question, language).length);
}

/**
 * The request M1 reads next: everything said so far, then the answer after its label, like "I want to book at 10 pm.
 * Visit day: Sunday". M1 reads the whole request each time, so nothing said before is lost.
 */
export function withAnswer(
  requestText: string,
  question: FollowUp,
  answer: string,
  language: ChatLanguage
): string {
  const words = answer.trim().replace(/\s+/g, ' ');
  const start = withLabel(requestText, question, language);
  if (!words || start.length >= MAX_REQUEST_CHARS) return requestText.trim();
  return (start + words).slice(0, MAX_REQUEST_CHARS);
}

/** M1 found no day and no time at all (422). Step 1 then asks when instead of showing an error. */
export function isNotUnderstood(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'INTENT_NOT_UNDERSTOOD';
}

/** Today's date for M1 (YYYY-MM-DD), the same way the booking page has always sent it. */
export function todayForM1(): string {
  return new Date().toISOString().split('T')[0]!;
}
