import { describe, it, expect } from 'vitest';
import { ApiError } from '@/core/api/api-error';
import {
  FOLLOW_UPS,
  answerRoom,
  isNotUnderstood,
  nextFollowUp,
  noDayGiven,
  withAnswer,
  type FollowUp,
} from './booking-chat';
import type { ParseIntentResponse, TimeOfDay } from './appointment';

/** M1's answer. A specialty unless the test is about the doctor question. */
function understood(
  summary_text: string,
  time_of_day: TimeOfDay,
  doctor: { doctor_id?: string | null; specialty?: string | null } = { specialty: 'Cardiology' }
): ParseIntentResponse {
  return {
    intent: {
      action: 'book',
      date_from: '2026-12-03',
      date_to: '2026-12-09',
      time_of_day,
      doctor_id: doctor.doctor_id ?? null,
      specialty: doctor.specialty ?? null,
    },
    summary_text,
    confidence: 0.9,
  };
}

const NO_DOCTOR = { doctor_id: null, specialty: null };

const NOTHING_ASKED = new Set<FollowUp>();

describe('noDayGiven: the "Any day:" start of the M1 summary', () => {
  it('is read in both languages', () => {
    expect(noDayGiven('Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00')).toBe(true);
    expect(noDayGiven('أي يوم: الخميس 3 ديسمبر إلى الأربعاء 9 ديسمبر، مساءً')).toBe(true);
  });

  it('is not there for a day, a week or as soon as possible', () => {
    expect(noDayGiven('Sun 6 Dec, evening')).toBe(false);
    expect(noDayGiven('Mon 7 Dec to Sun 13 Dec, any time')).toBe(false);
    expect(noDayGiven('As soon as possible: Wed 2 Dec to Tue 8 Dec, any time')).toBe(false);
  });
});

describe('nextFollowUp: what step 1 asks next', () => {
  it('asks when, as long as M1 finds no day and no time', () => {
    expect(nextFollowUp(null, NOTHING_ASKED)).toBe('when');
    expect(nextFollowUp(null, new Set<FollowUp>(['when']))).toBe('when');
  });

  it('asks which day for a time without a day', () => {
    const timeOnly = understood(
      'Any day: Thu 3 Dec to Wed 9 Dec, evening, around 22:00',
      'evening'
    );
    expect(nextFollowUp(timeOnly, NOTHING_ASKED)).toBe('day');
  });

  it('asks the time of day for a day without a time', () => {
    expect(
      nextFollowUp(understood('Mon 7 Dec to Sun 13 Dec, any time', 'any'), NOTHING_ASKED)
    ).toBe('time');
  });

  it('asks nothing when the request has a day, a time and a doctor or specialty', () => {
    expect(nextFollowUp(understood('Sun 6 Dec, evening', 'evening'), NOTHING_ASKED)).toBeNull();
    const withDoctor = understood('Sun 6 Dec, evening, with Dr. Sarah El-Masry', 'evening', {
      doctor_id: 'doc_004',
    });
    expect(nextFollowUp(withDoctor, NOTHING_ASKED)).toBeNull();
  });

  it('asks for a doctor or specialty last, when the request names neither', () => {
    const noDoctor = understood('Any day: Thu 3 Dec to Wed 9 Dec, any time', 'any', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, NOTHING_ASKED)).toBe('day');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day']))).toBe('time');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day', 'time']))).toBe('doctor');
  });

  it('asks each question once, so "Any … is fine" ends it', () => {
    const noDoctor = understood('Any day: Thu 3 Dec to Wed 9 Dec, any time', 'any', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['day', 'time', 'doctor']))).toBeNull();
  });

  it('does not ask for a doctor the booking link already chose', () => {
    const noDoctor = understood('Sun 6 Dec, evening', 'evening', NO_DOCTOR);
    expect(nextFollowUp(noDoctor, NOTHING_ASKED)).toBe('doctor');
    expect(nextFollowUp(noDoctor, new Set<FollowUp>(['doctor']))).toBeNull();
  });
});

describe('withAnswer: the request M1 reads next', () => {
  it('adds the answer after a label, so M1 reads it as the day or the time', () => {
    expect(withAnswer('I want to book with a doctor at 10 pm', 'day', 'Sunday', 'en')).toBe(
      'I want to book with a doctor at 10 pm. Visit day: Sunday'
    );
    expect(withAnswer('I want to visit a doctor next week.', 'time', ' after  5 pm ', 'en')).toBe(
      'I want to visit a doctor next week. Visit time: after 5 pm'
    );
    expect(withAnswer('عايز أحجز الساعة 10 بالليل', 'day', 'الأحد', 'ar')).toBe(
      'عايز أحجز الساعة 10 بالليل. يوم الزيارة: الأحد'
    );
  });

  it('keeps everything said before, answer after answer', () => {
    const first = withAnswer('I want to see a doctor', 'when', 'Sunday', 'en');
    expect(withAnswer(first, 'time', 'Evening', 'en')).toBe(
      'I want to see a doctor. When: Sunday. Visit time: Evening'
    );
  });

  it("stays within M1's 300 characters", () => {
    const long = 'a'.repeat(280);
    expect(answerRoom(long, 'day', 'en')).toBe(300 - 280 - '. Visit day: '.length);
    expect(withAnswer(long, 'day', 'next Sunday in the evening', 'en')).toHaveLength(300);
    expect(answerRoom('a'.repeat(299), 'day', 'en')).toBe(0);
    expect(withAnswer('a'.repeat(299), 'day', 'Sunday', 'en')).toBe('a'.repeat(299));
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
    expect(FOLLOW_UPS.doctor.quickReplies.map((reply) => reply.en)).toEqual([
      'Internal Medicine',
      'Cardiology',
      'Endocrinology & Diabetes',
      'Pulmonology',
      'Pediatrics',
      'Any doctor is fine',
    ]);
    expect(FOLLOW_UPS.doctor.quickReplies[1]?.ar).toBe('أمراض القلب والأوعية الدموية');
    expect(withAnswer('Next week in the morning', 'doctor', 'Cardiology', 'en')).toBe(
      'Next week in the morning. Doctor or specialty: Cardiology'
    );
  });

  it('a 422 with no day and no time is the only error step 1 answers with a question', () => {
    expect(isNotUnderstood(new ApiError(422, 'INTENT_NOT_UNDERSTOOD', 'No date or time'))).toBe(
      true
    );
    expect(isNotUnderstood(new ApiError(503, 'AI_UNAVAILABLE', 'AI is down'))).toBe(false);
    expect(isNotUnderstood(new Error('offline'))).toBe(false);
  });
});
