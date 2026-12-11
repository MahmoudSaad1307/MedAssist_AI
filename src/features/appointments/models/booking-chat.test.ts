import { describe, it, expect } from 'vitest';
import { ApiError } from '@/core/api/api-error';
import { MOCK_DOCTORS_FULL, MOCK_SPECIALTIES } from '@/features/clinic/mocks/clinic.data';
import {
  FOLLOW_UPS,
  MAX_ANSWER_CHARS,
  answered,
  asSoonAsPossible,
  beforeVisitText,
  chatRequest,
  doctorQuickReplies,
  earliestAnswer,
  fromToday,
  inThePast,
  isNotUnderstood,
  mentionsNoPreference,
  newlyUnderstood,
  nextFollowUp,
  noDayGiven,
  onlyNoPreference,
  pastText,
  saidAnyFor,
  saysPast,
  timeAnswer,
  unclearText,
  understoodText,
  type FollowUp,
} from './booking-chat';
import { mapClinicDoctorsToBookingDoctors } from './doctor-directory';

const TEST_DOCTORS = mapClinicDoctorsToBookingDoctors(MOCK_DOCTORS_FULL, MOCK_SPECIALTIES);
import type { ParseIntentResponse, TimeOfDay } from './appointment';

/** M1's answer. A specialty unless the test is about the doctor question. */
function understood(
  summary_text: string,
  time_of_day: TimeOfDay,
  doctor: { doctor_id?: string | null; specialty?: string | null } = { specialty: 'Cardiology' },
  dates: [string, string] = ['2026-12-03', '2026-12-09']
): ParseIntentResponse {
  return {
    intent: {
      action: 'book',
      date_from: dates[0],
      date_to: dates[1],
      time_of_day,
      doctor_id: doctor.doctor_id ?? null,
      specialty: doctor.specialty ?? null,
    },
    summary_text,
    confidence: 0.9,
  };
}

const NO_DOCTOR = { doctor_id: null, specialty: null };

const NOTHING_SETTLED = new Set<FollowUp>();

describe('noDayGiven and asSoonAsPossible: the start of the M1 summary', () => {
  it('"Any day:" is read in both languages', () => {
    expect(noDayGiven('Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00')).toBe(true);
    expect(noDayGiven('أي يوم: الخميس 3 ديسمبر إلى الأربعاء 9 ديسمبر، مساءً')).toBe(true);
  });

  it('"Any day:" is not there for a day, a week or as soon as possible', () => {
    expect(noDayGiven('Sun 6 Dec, evening')).toBe(false);
    expect(noDayGiven('Mon 7 Dec to Sun 13 Dec, any time')).toBe(false);
    expect(noDayGiven('As soon as possible: Wed 2 Dec to Tue 8 Dec, any time')).toBe(false);
  });

  it('"As soon as possible:" is read in both languages', () => {
    expect(asSoonAsPossible('As soon as possible: Wed 2 Dec to Tue 8 Dec, any time')).toBe(true);
    expect(asSoonAsPossible('في أقرب وقت: الأربعاء 2 ديسمبر إلى الثلاثاء 8 ديسمبر، أي وقت')).toBe(true);
    expect(asSoonAsPossible('Sun 6 Dec, evening')).toBe(false);
  });
});

describe('nextFollowUp: what step 1 asks next', () => {
  it('asks when, as long as M1 finds no day and no time', () => {
    expect(nextFollowUp(null, NOTHING_SETTLED)).toBe('when');
    expect(nextFollowUp(null, new Set<FollowUp>(['when']))).toBe('when');
  });

  it('asks which day for a time without a day', () => {
    const timeOnly = understood(
      'Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00',
      'evening'
    );
    expect(nextFollowUp(timeOnly, NOTHING_SETTLED)).toBe('day');
  });

  it('asks the time of day for a day without a time', () => {
    expect(
      nextFollowUp(understood('Mon 7 Dec to Sun 13 Dec, any time', 'any'), NOTHING_SETTLED)
    ).toBe('time');
  });

  it('asks nothing when the request has a day, a time and a doctor or specialty', () => {
    expect(nextFollowUp(understood('Sun 6 Dec, evening', 'evening'), NOTHING_SETTLED)).toBeNull();
    const withDoctor = understood('Sun 6 Dec, evening, with Dr. Sarah El-Masry', 'evening', {
      doctor_id: 'doc_004',
    });
    expect(nextFollowUp(withDoctor, NOTHING_SETTLED)).toBeNull();
  });

  it('asks for a doctor or specialty last, when the request names neither', () => {
    const noDoctor = understood('Any day: Thu 3 Dec to Wed 9 Dec, any time', 'any', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, NOTHING_SETTLED)).toBe('day');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day']))).toBe('time');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day', 'time']))).toBe('doctor');
  });

  it('a question the patient has no preference for is not asked again', () => {
    const noDoctor = understood('Any day: Thu 3 Dec to Wed 9 Dec, any time', 'any', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day', 'time', 'doctor']))).toBeNull();
  });

  it('does not ask for a doctor the booking link already chose', () => {
    const noDoctor = understood('Sun 6 Dec, evening', 'evening', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, NOTHING_SETTLED)).toBe('doctor');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['doctor']))).toBeNull();
  });
});

describe('answered: whether M1 now has what the question asked for', () => {
  it('a day, a time (or an exact time) and a doctor or specialty', () => {
    const timeOnly = understood('Any day: Thu 3 Dec to Wed 9 Dec, any time, around 10:00', 'any');
    expect(answered('day', timeOnly)).toBe(false);
    expect(answered('time', timeOnly)).toBe(true);
    expect(answered('doctor', timeOnly)).toBe(true);

    const sunday = understood('Sun 6 Dec, any time', 'any', NO_DOCTOR);
    expect(answered('day', sunday)).toBe(true);
    expect(answered('time', sunday)).toBe(false);
    expect(answered('doctor', sunday)).toBe(false);
    expect(answered('when', sunday)).toBe(true);
  });
});

describe('No preference: "not sure" means anything, "potato" means nothing', () => {
  it('a whole answer that only says the patient has no preference, in English and Arabic', () => {
    for (const text of [
      'hmm, not sure',
      'Hmm… I really don’t know',
      'idk',
      'whatever',
      'Any time is fine',
      'any',
      'anyone',
      "doesn't matter",
      'up to you',
      'umm',
      'مش عارف',
      'مش متأكدة',
      'أي وقت يناسبني',
      'مش فارقة',
      'زي ما تحب',
      'لا أعرف',
    ]) {
      expect(onlyNoPreference(text), text).toBe(true);
    }
  });

  it('not an answer with something else in it, or with nothing at all', () => {
    for (const text of ['potato', 'tomorrow', 'not sure, maybe tomorrow', 'any time on Sunday', 'ok', 'yes', '']) {
      expect(onlyNoPreference(text), text).toBe(false);
    }
  });

  it('a mention anywhere, for answers M1 found nothing in', () => {
    expect(mentionsNoPreference('not sure, maybe later')).toBe(true);
    expect(mentionsNoPreference('I want to see a doctor whenever')).toBe(true);
    expect(mentionsNoPreference('potato')).toBe(false);
    // Whole words only: "company" has "any" in it.
    expect(mentionsNoPreference('I want to bring my company')).toBe(false);
  });

  it('"any time", "any doctor": the questions already answered with "any"', () => {
    expect(saidAnyFor('next week, any time')).toEqual(['time']);
    expect(saidAnyFor('Any doctor is fine')).toEqual(['doctor']);
    expect(saidAnyFor('whenever, anyone')).toEqual(['day', 'time', 'doctor']);
    expect(saidAnyFor('الأسبوع الجاي أي وقت مع أي طبيب')).toEqual(['time', 'doctor']);
    expect(saidAnyFor('tomorrow morning')).toEqual([]);
  });
});

describe('What the assistant says back', () => {
  it('what M1 understood from the first message, in words', () => {
    const first = understood('Thu 3 Dec, morning', 'morning', NO_DOCTOR, ['2026-12-03', '2026-12-03']);
    const parts = newlyUnderstood(null, first, 'en');
    expect(parts).toEqual(['Thursday 3 December', 'in the morning']);
    expect(understoodText(parts, 'en')).toBe('Got it, Thursday 3 December, in the morning.');
  });

  it('only what the latest answer added, with a different start each time', () => {
    const before = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', NO_DOCTOR, ['2026-12-07', '2026-12-13']);
    const after = understood('Mon 7 Dec to Sun 13 Dec, evening, around 17:00, with Dr. Sarah El-Masry', 'evening', {
      doctor_id: 'doc_004',
    }, ['2026-12-07', '2026-12-13']);
    const parts = newlyUnderstood(before, after, 'en', TEST_DOCTORS);
    expect(parts).toEqual(['around 17:00', 'with Dr. Sarah El-Masry']);
    expect(understoodText(parts, 'en', 1)).toBe('Great, around 17:00, with Dr. Sarah El-Masry.');
    expect(newlyUnderstood(after, after, 'en')).toEqual([]);
    expect(understoodText([], 'en')).toBe('');
  });

  it('the earliest free times, a range of days, a specialty, and no made-up days for "Any day:"', () => {
    const earliest = understood('As soon as possible: Wed 2 Dec to Tue 8 Dec, any time', 'any', NO_DOCTOR);
    expect(newlyUnderstood(null, earliest, 'en')).toEqual(['the earliest free times']);
    const week = understood('Mon 7 Dec to Sun 13 Dec, any time', 'any', { specialty: 'Cardiology' }, [
      '2026-12-07',
      '2026-12-13',
    ]);
    expect(newlyUnderstood(null, week, 'en')).toEqual([
      'Monday 7 December to Sunday 13 December',
      'with a Cardiology doctor',
    ]);
    const timeOnly = understood('Any day: Thu 3 Dec to Wed 9 Dec, evening', 'evening', NO_DOCTOR);
    expect(newlyUnderstood(null, timeOnly, 'en')).toEqual(['in the evening']);
  });

  it('in Arabic', () => {
    const sunday = understood('الأحد 6 ديسمبر، مساءً', 'evening', NO_DOCTOR, ['2026-12-06', '2026-12-06']);
    expect(understoodText(newlyUnderstood(null, sunday, 'ar'), 'ar')).toBe('حسنًا، الأحد 6 ديسمبر، مساءً.');
    const cardiology = understood('الأحد 6 ديسمبر، مساءً', 'evening', { specialty: 'Cardiology' }, [
      '2026-12-06',
      '2026-12-06',
    ]);
    expect(newlyUnderstood(sunday, cardiology, 'ar', TEST_DOCTORS)).toEqual(['مع طبيب أمراض القلب والأوعية الدموية']);
  });

  it('asks again after an unclear answer, quoting it, in two wordings by turns', () => {
    const first = unclearText('when', 0, 'potato', 'en');
    expect(first).toBe(
      'Sorry, I didn\'t understand "⁨potato⁩". When would you like to come? You can name a day, a time or both, like "tomorrow morning" or "Sunday at 5 pm".'
    );
    expect(unclearText('when', 1, 'banana', 'en')).toMatch(/^"⁨banana⁩" doesn't tell me when/);
    expect(unclearText('when', 2, 'potato', 'en')).toBe(first);
    expect(unclearText('doctor', 0, 'Dr. House', 'ar')).toMatch(/^عذرًا، لم أجد "⁨Dr\. House⁩" بين أطبائنا/);
    // An answer's own "$&" stays as it is, and a long one is shortened.
    expect(unclearText('time', 0, 'a$&b', 'en')).toContain('"⁨a$&b⁩"');
    expect(unclearText('day', 0, 'x'.repeat(60), 'en')).toContain(`"⁨${'x'.repeat(40)}…⁩"`);
  });
});

describe('chatRequest: the request M1 reads next', () => {
  it('adds each answer after a label, so M1 reads it as the day or the time', () => {
    expect(
      chatRequest(
        'I want to book with a doctor at 10 pm',
        [{ question: 'day', text: 'Sunday' }],
        'en'
      )
    ).toBe('I want to book with a doctor at 10 pm. Visit day: Sunday');
    expect(
      chatRequest(
        'I want to visit a doctor next week.',
        [{ question: 'time', text: ' after  5 pm ' }],
        'en'
      )
    ).toBe('I want to visit a doctor next week. Visit time: after 5 pm');
    expect(
      chatRequest('عايز أحجز الساعة 10 بالليل', [{ question: 'day', text: 'الأحد' }], 'ar')
    ).toBe('عايز أحجز الساعة 10 بالليل. يوم الزيارة: الأحد');
  });

  it('keeps everything said before, answer after answer', () => {
    const answers = [
      { question: 'when', text: 'Sunday' },
      { question: 'time', text: 'Evening' },
    ] as const;
    expect(chatRequest('I want to see a doctor', [...answers], 'en')).toBe(
      'I want to see a doctor. When: Sunday. Visit time: Evening'
    );
    expect(chatRequest('I want to see a doctor', [], 'en')).toBe('I want to see a doctor');
  });

  it('"no preference" before anything was understood is read as the earliest free times', () => {
    expect(chatRequest('I want to see a doctor', [earliestAnswer('en')], 'en')).toBe(
      'I want to see a doctor. When: As soon as possible'
    );
    expect(chatRequest('عايز أشوف دكتور', [earliestAnswer('ar')], 'ar')).toBe(
      'عايز أشوف دكتور. الموعد: في أقرب وقت'
    );
  });

  it('shortens a long first message, never the answers, to stay within 300 characters', () => {
    // The first message nearly filled M1's 300 characters, so the answer used to be dropped or cut off.
    const longFirst = 'يشيسترينمسترنمؤكترنمتسمشنبتيسبتيسنمبتيكمسشنتبخهرتؤرة'
      .repeat(6)
      .slice(0, 295);
    const sent = chatRequest(longFirst, [{ question: 'when', text: 'الأسبوع القادم' }], 'ar');
    expect(sent.length).toBeLessThanOrEqual(300);
    expect(sent.endsWith('… الموعد: الأسبوع القادم')).toBe(true);
    expect(sent.startsWith(longFirst.slice(0, 100))).toBe(true);
  });

  it('keeps each answer to the answer box length', () => {
    const sent = chatRequest('Hi', [{ question: 'when', text: 'x'.repeat(200) }], 'en');
    expect(sent).toBe(`Hi. When: ${'x'.repeat(MAX_ANSWER_CHARS)}`);
  });

  it('three full answers still fit, with room left for the start of the first message', () => {
    const answers = [
      { question: 'when' as const, text: 'a'.repeat(MAX_ANSWER_CHARS) },
      { question: 'day' as const, text: 'b'.repeat(MAX_ANSWER_CHARS) },
      { question: 'doctor' as const, text: 'c'.repeat(MAX_ANSWER_CHARS) },
    ];
    const sent = chatRequest('z'.repeat(300), answers, 'en');
    expect(sent.length).toBeLessThanOrEqual(300);
    expect(sent).toMatch(/^z+… When: a+\. Visit day: b+\. Doctor or specialty: c+$/);
  });

  it('if the answers alone are too long, the newest one still reaches M1 whole', () => {
    const answers = (['when', 'doctor', 'doctor', 'doctor'] as const).map((question, index) => ({
      question,
      text: String(index).repeat(MAX_ANSWER_CHARS),
    }));
    const sent = chatRequest('Hi', answers, 'en');
    expect(sent.length).toBe(300);
    expect(sent.endsWith(`Doctor or specialty: ${'3'.repeat(MAX_ANSWER_CHARS)}`)).toBe(true);
  });
});

describe('Moving a visit to a day before it', () => {
  const friday = (summary: string, time: TimeOfDay) =>
    understood(summary, time, { specialty: null }, ['2026-12-04', '2026-12-04']);

  it('says the day asked for is before the visit, in both languages', () => {
    expect(beforeVisitText(friday('Fri 4 Dec, any time', 'any'), '2026-12-05T09:30:00+02:00', 'en')).toBe(
      'Friday 4 December is before your current visit (Saturday 5 December, 09:30), and a visit can only move to a later time.'
    );
    expect(beforeVisitText(friday('Fri 4 Dec at 08:00', 'morning'), '2026-12-05T09:30:00+02:00', 'ar')).toBe(
      'الجمعة 4 ديسمبر حوالي الساعة 08:00 قبل موعدك الحالي (السبت 5 ديسمبر، 09:30)، ويمكن نقل الموعد إلى وقت لاحق فقط.'
    );
  });

  it('keeps the time asked for, so it needn\'t be asked again', () => {
    expect(timeAnswer(friday('Fri 4 Dec, evening', 'evening'), 'en')).toEqual({ question: 'time', text: 'in the evening' });
    expect(timeAnswer(friday('Fri 4 Dec at 16:00', 'afternoon'), 'ar')).toEqual({
      question: 'time',
      text: 'حوالي الساعة 16:00',
    });
    expect(timeAnswer(friday('Fri 4 Dec, any time', 'any'), 'en')).toBeNull();
  });

  it('M1 then reads only the answers, without the first message and its day', () => {
    expect(
      chatRequest('', [{ question: 'time', text: 'in the evening' }, { question: 'day', text: 'Sunday' }], 'en')
    ).toBe('Visit time: in the evening. Visit day: Sunday');
    expect(chatRequest('', [], 'en')).toBe('');
  });
});

describe('the questions and quick answers', () => {
  it('only "any day / time / doctor is fine" keep what M1 understood', () => {
    expect(FOLLOW_UPS.when.quickReplies.filter((reply) => reply.keep)).toEqual([]);
    expect(
      FOLLOW_UPS.day.quickReplies.filter((reply) => reply.keep).map((reply) => reply.en)
    ).toEqual(['Any day is fine']);
    expect(
      FOLLOW_UPS.time.quickReplies.filter((reply) => reply.keep).map((reply) => reply.en)
    ).toEqual(['Any time is fine']);
    expect(
      FOLLOW_UPS.doctor.quickReplies.filter((reply) => reply.keep).map((reply) => reply.en)
    ).toEqual(['Any doctor is fine']);
  });

  it("offers the clinic's specialties once each, with the names M1 sends back", () => {
    const replies = doctorQuickReplies(TEST_DOCTORS);
    expect(replies.map((reply) => reply.en)).toEqual([
      'Internal Medicine',
      'Cardiology',
      'Endocrinology & Diabetes',
      'Pulmonology',
      'Pediatrics',
      'Any doctor is fine',
    ]);
    expect(replies[1]?.ar).toBe('أمراض القلب والأوعية الدموية');
    expect(
      chatRequest('Next week in the morning', [{ question: 'doctor', text: 'Cardiology' }], 'en')
    ).toBe('Next week in the morning. Doctor or specialty: Cardiology');
  });

  it('a 422 with no day and no time is the only error step 1 answers with a question', () => {
    expect(isNotUnderstood(new ApiError(422, 'INTENT_NOT_UNDERSTOOD', 'No date or time'))).toBe(
      true
    );
    expect(isNotUnderstood(new ApiError(503, 'AI_UNAVAILABLE', 'AI is down'))).toBe(false);
    expect(isNotUnderstood(new Error('offline'))).toBe(false);
  });
});

describe('a day that has passed is refused', () => {
  const TODAY = '2026-12-11';

  it('hears past words in English and Arabic', () => {
    for (const text of ['book yesterday', 'last week', 'two days ago', 'Last Friday evening', 'امبارح', 'أمس بالليل', 'الأسبوع اللي فات', 'الخميس الماضي']) {
      expect(saysPast(text), text).toBe(true);
    }
  });

  it('lets a later day through, even when the past is mentioned', () => {
    for (const text of ['I booked last week, move it to Sunday', 'yesterday was busy, tomorrow please', 'next week', 'the last slot of the day', 'الأسبوع الجاي', 'كنت حاجز امبارح، عايز بكرة']) {
      expect(saysPast(text), text).toBe(false);
    }
  });

  it('refuses days M1 read before today, and past words whatever M1 read', () => {
    expect(inThePast(understood('Thu 10 Dec', 'evening', {}, ['2026-12-10', '2026-12-10']), '10 dec', TODAY)).toBe(true);
    expect(inThePast(understood('Fri 11 Dec', 'evening', {}, ['2026-12-11', '2026-12-11']), 'today', TODAY)).toBe(false);
    expect(inThePast(understood('This week', 'any', {}, ['2026-12-05', '2026-12-11']), 'this week', TODAY)).toBe(false);
    expect(inThePast(understood('This week', 'any', {}, ['2026-12-05', '2026-12-11']), 'last week', TODAY)).toBe(true);
    expect(inThePast(null, 'yesterday', TODAY)).toBe(true);
    expect(inThePast(null, 'potato', TODAY)).toBe(false);
  });

  it('searches from today when the days start before it', () => {
    const week = understood('This week', 'any', {}, ['2026-12-05', '2026-12-11']);
    expect(fromToday(week, TODAY).intent).toMatchObject({ date_from: '2026-12-11', date_to: '2026-12-11' });
    const later = understood('Next week', 'any', {}, ['2026-12-12', '2026-12-18']);
    expect(fromToday(later, TODAY)).toBe(later);
  });

  it('says which day has passed, or that the day has', () => {
    const past = understood('Thu 10 Dec', 'evening', {}, ['2026-12-10', '2026-12-10']);
    expect(pastText(past, TODAY, 'en')).toBe('Thursday 10 December has already passed, so I can only look from today on.');
    expect(pastText(null, TODAY, 'en')).toBe('That day has already passed, so I can only look from today on.');
    expect(pastText(null, TODAY, 'ar')).toBe('هذا اليوم قد مضى، لذلك أبحث فقط من اليوم فصاعدًا.');
  });
});
