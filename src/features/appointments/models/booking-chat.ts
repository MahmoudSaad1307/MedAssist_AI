import { ApiError } from '@/core/api/api-error';
import type { ParseIntentResponse, TimeOfDay } from './appointment';
import { clockText, requestedMinutes } from './best-slots';
import { bookingDoctorName, doctorsForSpecialty, type BookingDoctor } from './doctor-directory';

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
  /**
   * Said instead of the question when an answer has nothing in it for the question ("potato"). The two take turns, so
   * the patient never gets the same words twice in a row. {answer} is the answer, quoted.
   */
  unclear: [Words, Words];
  /** Said when the patient has no preference ("not sure", "any time"), before going on. */
  noPreference: Words;
  /** Written before the answer in the request M1 reads, so "10" is read as a day or as a time. */
  label: Words;
  quickReplies: QuickReply[];
}

/** The quick answer for the earliest free times. M1 also reads it when the patient has no preference at all. */
const AS_SOON_AS_POSSIBLE: QuickReply = { en: 'As soon as possible', ar: 'في أقرب وقت' };

/** Build specialty quick-reply chips dynamically from loaded clinic doctors. */
export function doctorQuickReplies(doctors: BookingDoctor[]): QuickReply[] {
  const specialties = [
    ...new Map(
      doctors.map((doctor) => [
        doctor.specialty_en,
        { en: doctor.specialty_en, ar: doctor.specialty_ar },
      ])
    ).values(),
  ];
  return [...specialties, ...FOLLOW_UPS.doctor.quickReplies];
}

export const FOLLOW_UPS: Record<FollowUp, FollowUpWords> = {
  when: {
    question: {
      en: 'When would you like to come? Tell me a day, a time or both, like "tomorrow morning" or "Sunday at 5 pm".',
      ar: 'متى تحب أن تحضر؟ اكتب يومًا أو وقتًا أو الاثنين، مثل "غدًا صباحًا" أو "الأحد الساعة 5 مساءً".',
    },
    unclear: [
      {
        en: 'Sorry, I didn\'t understand {answer}. When would you like to come? You can name a day, a time or both, like "tomorrow morning" or "Sunday at 5 pm".',
        ar: 'عذرًا، لم أفهم {answer}. متى تحب أن تحضر؟ اذكر يومًا أو وقتًا أو الاثنين، مثل "غدًا صباحًا" أو "الأحد الساعة 5 مساءً".',
      },
      {
        en: '{answer} doesn\'t tell me when you\'d like to come. Try a day or a time, like "next Monday" or "tomorrow evening", or tap an option below. If you\'re not sure yet, just say so.',
        ar: 'لم يتضح لي من {answer} متى تحب أن تحضر. جرّب يومًا أو وقتًا، مثل "الاثنين القادم" أو "غدًا مساءً"، أو اختر من الخيارات بالأسفل. وإذا لم تكن متأكدًا بعد، فأخبرني بذلك.',
      },
    ],
    noPreference: {
      en: "No problem, I'll look for the earliest free times.",
      ar: 'لا مشكلة، سأبحث لك عن أقرب المواعيد المتاحة.',
    },
    label: { en: 'When:', ar: 'الموعد:' },
    quickReplies: [
      { en: 'Tomorrow morning', ar: 'غدًا صباحًا' },
      { en: 'Next week', ar: 'الأسبوع القادم' },
      AS_SOON_AS_POSSIBLE,
    ],
  },
  day: {
    question: {
      en: 'Which day would you like to come? Say a day, a date or a week, like "Sunday", "the 10th" or "next week".',
      ar: 'في أي يوم تحب أن تحضر؟ اذكر يومًا أو تاريخًا أو أسبوعًا، مثل "الأحد" أو "يوم 10" أو "الأسبوع القادم".',
    },
    unclear: [
      {
        en: 'Sorry, I couldn\'t find a day in {answer}. Which day would you like to come? Like "Sunday", "the 10th" or "next week".',
        ar: 'عذرًا، لم أجد يومًا في {answer}. في أي يوم تحب أن تحضر؟ مثل "الأحد" أو "يوم 10" أو "الأسبوع القادم".',
      },
      {
        en: '{answer} doesn\'t look like a day to me. Try "tomorrow" or "next Monday", or tap an option below. If any day works, just say so.',
        ar: 'لا يبدو لي أن {answer} يوم. جرّب "غدًا" أو "الاثنين القادم"، أو اختر من الخيارات بالأسفل. وإذا كان أي يوم يناسبك، فأخبرني بذلك.',
      },
    ],
    // No day given: M1 searches the 7 days from tomorrow.
    noPreference: {
      en: "No problem, I'll look at the next 7 days.",
      ar: 'لا مشكلة، سأبحث في الأيام السبعة القادمة.',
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
    unclear: [
      {
        en: 'Sorry, I couldn\'t find a time in {answer}. What time of day suits you? Like "morning" or "after 5 pm".',
        ar: 'عذرًا، لم أجد وقتًا في {answer}. أي وقت من اليوم يناسبك؟ مثل "الصباح" أو "بعد الساعة 5 مساءً".',
      },
      {
        en: '{answer} doesn\'t look like a time to me. Pick morning, afternoon or evening below, or type a time like "at 10 am". If any time works, just say so.',
        ar: 'لا يبدو لي أن {answer} وقت. اختر الصباح أو بعد الظهر أو المساء من الأسفل، أو اكتب وقتًا مثل "الساعة 10 صباحًا". وإذا كان أي وقت يناسبك، فأخبرني بذلك.',
      },
    ],
    noPreference: {
      en: "No problem, I'll look at all times of day.",
      ar: 'لا مشكلة، سأبحث في كل أوقات اليوم.',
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
    unclear: [
      {
        en: 'Sorry, I couldn\'t match {answer} to one of our doctors or specialties. Pick a specialty below, or type a doctor\'s name like "Dr. Sarah".',
        ar: 'عذرًا، لم أجد {answer} بين أطبائنا أو تخصصاتنا. اختر تخصصًا من الأسفل، أو اكتب اسم الطبيب مثل "د. سارة".',
      },
      {
        en: '{answer} isn\'t one of our doctors or specialties. Tap a specialty below, or say "any doctor" and I\'ll show you all of them.',
        ar: 'لم أجد {answer} بين أطبائنا أو تخصصاتنا. اختر تخصصًا من الأسفل، أو قل "أي طبيب" وسأعرض لك كل الأطباء.',
      },
    ],
    noPreference: {
      en: "No problem, I'll show you all our doctors.",
      ar: 'لا مشكلة، سأعرض لك كل الأطباء.',
    },
    label: { en: 'Doctor or specialty:', ar: 'الطبيب أو التخصص:' },
    quickReplies: [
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

/** The patient asked for the earliest free times: the summary starts with "As soon as possible:" (same function). */
export function asSoonAsPossible(summaryText: string): boolean {
  const start = summaryText.trimStart();
  return start.startsWith('As soon as possible:') || start.startsWith('في أقرب وقت:');
}

/** M1's answer has what the question asks for. Any 'when' answer M1 could read does: otherwise it answers 422. */
export function answered(question: FollowUp, result: ParseIntentResponse): boolean {
  switch (question) {
    case 'when':
      return true;
    case 'day':
      return !noDayGiven(result.summary_text);
    case 'time':
      return result.intent.time_of_day !== 'any' || requestedMinutes(result.summary_text) !== null;
    case 'doctor':
      // The contract's own fields: null when the patient named no doctor and no specialty (or one we don't have).
      return Boolean(result.intent.doctor_id || result.intent.specialty);
  }
}

/**
 * The next question, or null when step 2 can show the request. `result` is null when M1 found no day and no time at
 * all (INTENT_NOT_UNDERSTOOD). A question stays open until it is answered or settled: the patient said they have no
 * preference ("not sure", "any time"), or the page already knows (a doctor chosen by the booking link).
 */
export function nextFollowUp(
  result: ParseIntentResponse | null,
  settled: ReadonlySet<FollowUp>
): FollowUp | null {
  if (!result) return 'when';
  const order: FollowUp[] = ['day', 'time', 'doctor'];
  return order.find((question) => !settled.has(question) && !answered(question, result)) ?? null;
}

// ---------- Answers with no preference: "hmm, not sure", "any time", "مش عارف" ----------

/** The words of a text, to compare: lower case, one form of each Arabic letter, no marks, apostrophes or punctuation. */
function wordsOf(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '') // Arabic short vowels and the stretching line
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/['‘’`]/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** No preference, whatever the question was. */
const NO_PREFERENCE = [
  'not sure', 'unsure', 'not certain', "don't know", 'do not know', 'dunno', 'idk', 'no idea', 'no clue',
  'undecided', "haven't decided", 'no preference', 'no particular', 'nothing in particular', 'nothing specific',
  "doesn't matter", 'does not matter', 'no matter', "don't mind", 'do not mind', "don't care", 'do not care',
  'any', 'anything', 'whatever', 'whichever', 'whenever', 'either', 'up to you', 'you choose', 'you decide',
  'you pick', 'your choice', 'your call', 'surprise me', 'flexible', "i'm easy", 'available', 'free',
  'مش عارف', 'مش عارفة', 'معرفش', 'ماعرفش', 'مش متأكد', 'مش متأكدة', 'مو متأكد', 'غير متأكد', 'غير متأكدة',
  'لست متأكدًا', 'لست متأكدة', 'لا أعرف', 'لا أدري', 'ما أدري', 'مدري', 'مش فارق', 'مش فارقة', 'ميفرقش',
  'مايفرقش', 'لا يهم', 'لا فرق', 'مفيش فرق', 'مش مهم', 'أي', 'أي حاجة', 'أي شيء', 'أي شي', 'اللي تشوفه',
  'زي ما تحب', 'زي ما تشوف', 'على راحتك', 'براحتك', 'انت اختار', 'اختار انت', 'اختر أنت', 'كله ماشي', 'كله واحد',
  'عادي', 'المتاح', 'متاح', 'الفاضي', 'فاضي',
];

/** "Any time", "any doctor": no preference for one question in particular, so it needn't be asked. */
const ANY_FOR: Record<Exclude<FollowUp, 'when'>, string[]> = {
  day: ['any day', 'anyday', 'any date', 'whatever day', 'whichever day', 'whenever', 'أي يوم', 'أي تاريخ'],
  time: [
    'any time', 'anytime', 'any hour', 'whatever time', 'whenever', 'all day', 'أي وقت', 'أي ساعة', 'طول اليوم',
  ],
  doctor: [
    'any doctor', 'any dr', 'anyone', 'anybody', 'whoever', 'any specialty', 'any specialist', 'whatever doctor',
    'whichever doctor', 'أي دكتور', 'أي دكتورة', 'أي طبيب', 'أي طبيبة', 'أي حد', 'أي أحد', 'أي تخصص',
  ],
};

/** Words that don't change what an answer says: "hmm, I'm really not sure", "any time is fine", "أي وقت يناسبني". */
const FILLERS = new Set(
  wordsOf(`
    well so honestly actually really ok okay yeah yes i i'm am just still yet guess think maybe please thanks thank
    you sorry the a an is it it's that this fine good great with me to be for all totally quite about works time day
    date doctor dr of what what's do does have are there
    يعني والله بصراحة صراحة طيب تمام ماشي آه أيوه نعم أنا حاليا لسه بس خلاص من فضلك لو سمحت شكرا يناسبني مناسب كويس
    وقت يوم دكتور دكتورة طبيب طبيبة ميعاد موعد ده دي كله معايا عندي ليا لي هو هي في
  `)
);

/** Thinking out loud: "hmm", "umm", "uh", "ممم". */
const HESITATION = /^(?:h+m+|u+m+|u+h+|e+r+m*|a+h+|م{2,}|ا+م{2,}|ه+م{2,})$/u;

/** Each phrase as words, the longest first, so "any time" is found before "any". */
const phrasesOf = (phrases: string[]) =>
  phrases
    .map(wordsOf)
    .filter((words) => words.length > 0)
    .sort((a, b) => b.length - a.length);

const NO_PREFERENCE_PHRASES = phrasesOf([...NO_PREFERENCE, ...Object.values(ANY_FOR).flat()]);
const ANY_FOR_PHRASES = {
  day: phrasesOf(ANY_FOR.day),
  time: phrasesOf(ANY_FOR.time),
  doctor: phrasesOf(ANY_FOR.doctor),
};

/** Whether any of the phrases is in the words (whole words only), and the words left when they are taken out. */
function findPhrases(words: string[], phrases: string[][]): { found: boolean; rest: string[] } {
  const rest: string[] = [];
  let found = false;
  let index = 0;
  while (index < words.length) {
    const at = index;
    const phrase = phrases.find((candidate) => candidate.every((word, offset) => words[at + offset] === word));
    if (phrase) {
      found = true;
      index += phrase.length;
    } else {
      rest.push(...words.slice(at, at + 1));
      index += 1;
    }
  }
  return { found, rest };
}

/** The whole answer only says the patient has no preference: "hmm, not sure", "any time is fine", "مش عارف". */
export function onlyNoPreference(text: string): boolean {
  const { found, rest } = findPhrases(wordsOf(text), NO_PREFERENCE_PHRASES);
  const hesitant = (word: string) => HESITATION.test(word);
  return (found || rest.some(hesitant)) && rest.every((word) => FILLERS.has(word) || hesitant(word));
}

/** Somewhere in the text the patient says they have no preference: "not sure, maybe", "whenever". */
export function mentionsNoPreference(text: string): boolean {
  return findPhrases(wordsOf(text), NO_PREFERENCE_PHRASES).found;
}

/** The questions the text already answers with "any": "any time" answers the time, "any doctor" the doctor. */
export function saidAnyFor(text: string): FollowUp[] {
  const words = wordsOf(text);
  return (['day', 'time', 'doctor'] as const).filter(
    (question) => findPhrases(words, ANY_FOR_PHRASES[question]).found
  );
}

// ---------- Days that have passed ----------

const WEEKDAYS_EN = ['saturday', 'sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday'];
const WEEKDAYS_AR = ['السبت', 'الأحد', 'الاثنين', 'الإثنين', 'التلات', 'الثلاثاء', 'الأربع', 'الأربعاء', 'الخميس', 'الجمعة'];

/** A day that has passed: "yesterday", "last week", "two days ago", "امبارح", "الأسبوع اللي فات". */
const PAST = [
  'yesterday', 'ago', 'last week', 'last weekend', 'last month', 'last year', 'last night', 'previous week',
  'previous day', 'past week', ...WEEKDAYS_EN.map((day) => `last ${day}`),
  'أمس', 'بالأمس', 'امبارح', 'إمبارح', 'مبارح', 'البارحة', 'الأسبوع الماضي', 'الأسبوع اللي فات', 'الشهر الماضي',
  'الشهر اللي فات', 'السنة الماضية', 'السنة اللي فاتت',
  ...WEEKDAYS_AR.flatMap((day) => [`${day} الماضي`, `${day} الماضية`, `${day} اللي فات`, `${day} اللي فاتت`]),
];

/** A day still to come, so "I booked last week, move it to Sunday" asks for a later day. */
const FUTURE = [
  'today', 'tonight', 'tomorrow', 'next', 'coming', 'upcoming', 'later', 'after', ...WEEKDAYS_EN,
  'اليوم', 'النهارده', 'النهاردة', 'الليلة', 'غدًا', 'غدا', 'بكرة', 'بكره', 'القادم', 'القادمة', 'الجاي', 'الجاية',
  'بعد', ...WEEKDAYS_AR,
];

const PAST_PHRASES = phrasesOf(PAST);
const FUTURE_PHRASES = phrasesOf(FUTURE);

/** The text asks for a day that has passed ("book yesterday", "last week", "امبارح") and names no day still to come. */
export function saysPast(text: string): boolean {
  const { found, rest } = findPhrases(wordsOf(text), PAST_PHRASES);
  return found && !findPhrases(rest, FUTURE_PHRASES).found;
}

/**
 * Whether the request is for a day that has passed: the words say so, or every day M1 read is before today (the
 * clinic's date). Refused at once in booking and rescheduling, never taken and confirmed.
 */
export function inThePast(result: ParseIntentResponse | null, said: string, today: string): boolean {
  return saysPast(said) || (result !== null && result.intent.date_to < today);
}

/** What M1 read, from today on: "this week" on a Wednesday searches Wednesday to Friday. */
export function fromToday(result: ParseIntentResponse, today: string): ParseIntentResponse {
  return result.intent.date_from < today ? { ...result, intent: { ...result.intent, date_from: today } } : result;
}

// ---------- The request M1 reads ----------

/**
 * The longest answer the box takes: enough for "next Sunday at 5 pm with Dr. Sarah". Usually at most three answers
 * are kept (when, then the day or the time, then the doctor), so they fit in M1's 300 characters.
 */
export const MAX_ANSWER_CHARS = 60;

/** One answer the patient gave, to the question it answers. */
export interface ChatAnswer {
  question: FollowUp;
  text: string;
}

/** What M1 reads when the patient has no preference at all: the "As soon as possible" answer. */
export function earliestAnswer(language: ChatLanguage): ChatAnswer {
  return { question: 'when', text: AS_SOON_AS_POSSIBLE[language] };
}

const tidy = (text: string) => text.trim().replace(/\s+/g, ' ');

/**
 * The request M1 reads: the first message, then each answer after its label, like "I want to book at 10 pm. Visit
 * day: Sunday". M1 reads the whole request each time, so nothing said before is lost. When it is longer than M1's 300
 * characters, the first message is shortened (its start kept, then "…"), never the answers: they hold what was missing.
 * If the answers alone are too long, the newest are kept, so the latest answer always reaches M1.
 */
export function chatRequest(
  firstMessage: string,
  answers: ChatAnswer[],
  language: ChatLanguage
): string {
  const first = tidy(firstMessage);
  const said = answers
    .map((answer) => ({ ...answer, text: tidy(answer.text).slice(0, MAX_ANSWER_CHARS) }))
    .filter((answer) => answer.text)
    .map((answer) => `${FOLLOW_UPS[answer.question].label[language]} ${answer.text}`)
    .join('. ');
  if (!said) return first.slice(0, MAX_REQUEST_CHARS);
  if (!first) return said.slice(-MAX_REQUEST_CHARS); // the first message was set aside (a day before the visit)

  const whole = `${first}${/[.!?؟]$/.test(first) ? ' ' : '. '}${said}`;
  if (whole.length <= MAX_REQUEST_CHARS) return whole;
  const room = MAX_REQUEST_CHARS - said.length - 2; // "…" and a space before the answers
  return room > 0 ? `${first.slice(0, room).trimEnd()}… ${said}` : said.slice(-MAX_REQUEST_CHARS);
}

// ---------- What the assistant says back ----------

const DAY_FORMAT: Record<ChatLanguage, Intl.DateTimeFormat> = {
  en: new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }),
  ar: new Intl.DateTimeFormat('ar-EG-u-nu-latn', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }),
};

/** "Thursday 3 December" or "الخميس 3 ديسمبر", from M1's YYYY-MM-DD (already the clinic's day). */
function dayText(isoDate: string, language: ChatLanguage): string {
  return DAY_FORMAT[language].format(new Date(`${isoDate}T00:00:00Z`)).replace(/[,،]/g, '');
}

const TIMES_OF_DAY: Record<Exclude<TimeOfDay, 'any'>, Words> = {
  morning: { en: 'in the morning', ar: 'صباحًا' },
  afternoon: { en: 'in the afternoon', ar: 'بعد الظهر' },
  evening: { en: 'in the evening', ar: 'مساءً' },
};

const SAID = {
  earliest: { en: 'the earliest free times', ar: 'أقرب المواعيد المتاحة' },
  to: { en: 'to', ar: 'إلى' },
  around: { en: 'around', ar: 'حوالي الساعة' },
  with: { en: 'with', ar: 'مع' },
};

/** M1's days in words: "Friday 4 December", or "Monday 30 November to Friday 4 December". */
function daysText(dateFrom: string, dateTo: string, language: ChatLanguage): string {
  return dateFrom === dateTo
    ? dayText(dateFrom, language)
    : `${dayText(dateFrom, language)} ${SAID.to[language]} ${dayText(dateTo, language)}`;
}

/** "with a Cardiology doctor" or "مع طبيب أمراض القلب والأوعية الدموية". */
function specialtyText(specialty: string, language: ChatLanguage, doctors: BookingDoctor[] = []): string {
  if (language === 'en') return `with ${/^[aeiou]/i.test(specialty) ? 'an' : 'a'} ${specialty} doctor`;
  return `مع طبيب ${doctorsForSpecialty(specialty, doctors)[0]?.specialty_ar ?? specialty}`;
}

/**
 * What M1 understood that it didn't before, in words: ["Thursday 3 December", "in the morning"]. Everything, when
 * there was nothing before. Only the contract's fields and the summary's signs above are read, never AI text.
 */
export function newlyUnderstood(
  before: ParseIntentResponse | null,
  after: ParseIntentResponse,
  language: ChatLanguage,
  doctors: BookingDoctor[] = []
): string[] {
  const parts: string[] = [];
  const { date_from, date_to, time_of_day, doctor_id, specialty } = after.intent;

  const earliest = asSoonAsPossible(after.summary_text);
  const anyDay = noDayGiven(after.summary_text);
  const whenBefore =
    before &&
    [before.intent.date_from, before.intent.date_to, asSoonAsPossible(before.summary_text), noDayGiven(before.summary_text)].join();
  if (whenBefore !== [date_from, date_to, earliest, anyDay].join()) {
    if (earliest) parts.push(SAID.earliest[language]);
    else if (!anyDay) parts.push(daysText(date_from, date_to, language));
  }

  const minutes = requestedMinutes(after.summary_text);
  if (minutes !== null) {
    if (!before || minutes !== requestedMinutes(before.summary_text)) {
      parts.push(`${SAID.around[language]} ${clockText(minutes)}`);
    }
  } else if (time_of_day !== 'any' && time_of_day !== before?.intent.time_of_day) {
    parts.push(TIMES_OF_DAY[time_of_day][language]);
  }

  if (doctor_id && doctor_id !== before?.intent.doctor_id) {
    const name = bookingDoctorName(doctor_id, language === 'ar', doctors);
    if (name) parts.push(`${SAID.with[language]} ${name}`);
  } else if (!doctor_id && specialty && specialty !== before?.intent.specialty) {
    parts.push(specialtyText(specialty, language, doctors));
  }
  return parts;
}

const GOT_IT: [Words, Words] = [
  { en: 'Got it', ar: 'حسنًا' },
  { en: 'Great', ar: 'ممتاز' },
];

/** "Got it, Thursday 3 December, in the morning.", or '' for nothing. `turn` takes the two starts in turns. */
export function understoodText(parts: string[], language: ChatLanguage, turn = 0): string {
  if (parts.length === 0) return '';
  const comma = language === 'ar' ? '،' : ',';
  const start = (turn % 2 === 0 ? GOT_IT[0] : GOT_IT[1])[language];
  return `${start}${comma} ${parts.join(`${comma} `)}.`;
}

/**
 * Rescheduling, when what M1 read is before the visit being moved (fromVisitOn in reschedule.ts): said instead of
 * "Got it", and followed by the day question again. "Friday 4 December is before your current visit (Saturday 5
 * December, 09:30), and a visit can only move to a later time."
 */
export function beforeVisitText(
  result: ParseIntentResponse,
  visitStart: string,
  language: ChatLanguage
): string {
  const minutes = requestedMinutes(result.summary_text);
  const asked = [
    daysText(result.intent.date_from, result.intent.date_to, language),
    ...(minutes === null ? [] : [`${SAID.around[language]} ${clockText(minutes)}`]),
  ].join(' ');
  const visit = `${dayText(visitStart.slice(0, 10), language)}${language === 'ar' ? '،' : ','} ${visitStart.slice(11, 16)}`;
  return language === 'ar'
    ? `${asked} قبل موعدك الحالي (${visit})، ويمكن نقل الموعد إلى وقت لاحق فقط.`
    : `${asked} is before your current visit (${visit}), and a visit can only move to a later time.`;
}

/**
 * A request for a day that has passed (inThePast): said instead of "Got it", and followed by the day question again.
 * "Thursday 10 December has already passed, so I can only look from today on."
 */
export function pastText(result: ParseIntentResponse | null, today: string, language: ChatLanguage): string {
  const asked =
    result && result.intent.date_to < today
      ? daysText(result.intent.date_from, result.intent.date_to, language)
      : null;
  if (language === 'ar') {
    return `${asked ?? 'هذا اليوم'} قد مضى، لذلك أبحث فقط من اليوم فصاعدًا.`;
  }
  return `${asked ?? 'That day'} has already passed, so I can only look from today on.`;
}

/**
 * The time a request asked for, as an answer M1 can read again ("Visit time: in the evening"), or null. Kept when the
 * rest of the first message is set aside because its day was before the visit being moved.
 */
export function timeAnswer(result: ParseIntentResponse, language: ChatLanguage): ChatAnswer | null {
  const minutes = requestedMinutes(result.summary_text);
  if (minutes !== null) return { question: 'time', text: `${SAID.around[language]} ${clockText(minutes)}` };
  const { time_of_day } = result.intent;
  return time_of_day === 'any' ? null : { question: 'time', text: TIMES_OF_DAY[time_of_day][language] };
}

/**
 * The question again, after an answer with nothing in it for it, quoting the answer: 'Sorry, I didn't understand
 * "potato". When would you like to come? …'. `misses` (the answers missed so far) takes the two wordings in turns.
 */
export function unclearText(
  question: FollowUp,
  misses: number,
  answer: string,
  language: ChatLanguage
): string {
  const words = FOLLOW_UPS[question].unclear[misses % 2 === 0 ? 0 : 1][language];
  const short = answer.length > 40 ? `${answer.slice(0, 40).trimEnd()}…` : answer;
  // Isolated, so an English answer keeps its place in an Arabic sentence and the other way round.
  const quoted = `"⁨${short}⁩"`;
  return words.replace('{answer}', () => quoted);
}

/** M1 found no day and no time at all (422). Step 1 then asks when instead of showing an error. */
export function isNotUnderstood(error: unknown): boolean {
  return error instanceof ApiError && error.code === 'INTENT_NOT_UNDERSTOOD';
}
