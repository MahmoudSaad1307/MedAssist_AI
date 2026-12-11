import { describe, it, expect } from 'vitest';
import { canMoveTo, fromVisitOn, rescheduleSearch, visitDay } from './reschedule';
import type { Appointment, ParseIntentResponse, SlotItem, TimeOfDay } from './appointment';

/** Friday 4 December at 12:00 with Dr. Tarek. */
const VISIT: Appointment = {
  appointment_id: 'apt_0033',
  patient_id: 'pat_001',
  doctor_id: 'doc_003',
  doctor_name: 'Dr. Tarek Mansour',
  start: '2026-12-04T12:00:00+02:00',
  end: '2026-12-04T12:30:00+02:00',
  status: 'booked',
  reminder_at: '2026-12-03T12:00:00+02:00',
};

/** The day the visit was booked: before the visit, so the visit's own day is the earliest. */
const TODAY = '2026-12-01';

function understood(
  summary_text: string,
  [date_from, date_to]: [string, string],
  time_of_day: TimeOfDay = 'any',
  doctor_id: string | null = null
): ParseIntentResponse {
  return {
    intent: { action: 'book', date_from, date_to, time_of_day, doctor_id, specialty: null },
    summary_text,
    confidence: 0.9,
  };
}

const slot = (start: string, end: string): SlotItem => ({
  slot_id: `slot_${start}`,
  doctor_id: 'doc_003',
  doctor_name: 'Dr. Tarek Mansour',
  start,
  end,
});

describe('rescheduleSearch: where to look for the new time', () => {
  it('the days and part of the day asked for, with the same doctor', () => {
    expect(visitDay(VISIT)).toBe('2026-12-04');
    // A doctor named in the request doesn't change it: a moved visit stays with its doctor.
    const sunday = understood('Sun 6 Dec, evening', ['2026-12-06', '2026-12-06'], 'evening', 'doc_004');
    expect(rescheduleSearch(sunday, VISIT, TODAY)).toEqual({
      date_from: '2026-12-06',
      date_to: '2026-12-06',
      time_of_day: 'evening',
      doctor_id: 'doc_003',
    });
  });

  it("starts no earlier than the visit's day, since a visit only moves later", () => {
    const week = understood('Thu 3 Dec to Wed 9 Dec, any time', ['2026-12-03', '2026-12-09']);
    expect(rescheduleSearch(week, VISIT, TODAY)).toMatchObject({ date_from: '2026-12-04', date_to: '2026-12-09' });
  });

  it("as soon as possible is the 7 days from the visit's day", () => {
    const earliest = understood('As soon as possible: Thu 3 Dec to Wed 9 Dec, any time', [
      '2026-12-03',
      '2026-12-09',
    ]);
    expect(rescheduleSearch(earliest, VISIT, TODAY)).toMatchObject({ date_from: '2026-12-04', date_to: '2026-12-10' });
  });

  it('nothing to search when every day asked for is before the visit', () => {
    const thursday = understood('Thu 3 Dec, morning', ['2026-12-03', '2026-12-03'], 'morning');
    expect(rescheduleSearch(thursday, VISIT, TODAY)).toBeNull();
  });

  it("any day is the 7 days from the visit's day too, since M1's own start tomorrow", () => {
    const anyDay = understood('Any day: Sat 28 Nov to Fri 4 Dec, evening', ['2026-11-28', '2026-12-04'], 'evening');
    expect(rescheduleSearch(anyDay, VISIT, TODAY)).toMatchObject({ date_from: '2026-12-04', date_to: '2026-12-10' });
  });
});

describe('fromVisitOn: what the conversation may take when moving a visit', () => {
  it('refuses days before the visit, and an exact time on its day no later than the visit', () => {
    expect(fromVisitOn(understood('Thu 3 Dec, morning', ['2026-12-03', '2026-12-03'], 'morning'), VISIT, TODAY)).toBe('before');
    expect(fromVisitOn(understood('Fri 4 Dec at 11:00', ['2026-12-04', '2026-12-04'], 'morning'), VISIT, TODAY)).toBe('before');
    expect(fromVisitOn(understood('Fri 4 Dec at 12:00', ['2026-12-04', '2026-12-04'], 'afternoon'), VISIT, TODAY)).toBe('before');
  });

  it('keeps later days and later times on its day as they are', () => {
    const later = understood('Fri 4 Dec at 15:00', ['2026-12-04', '2026-12-04'], 'afternoon');
    expect(fromVisitOn(later, VISIT, TODAY)).toBe(later);
    const sameDay = understood('Fri 4 Dec, any time', ['2026-12-04', '2026-12-04']);
    expect(fromVisitOn(sameDay, VISIT, TODAY)).toBe(sameDay);
  });

  it("starts days that reach past the visit at its day, so only those are said back", () => {
    const week = understood('Thu 3 Dec to Wed 9 Dec, any time', ['2026-12-03', '2026-12-09']);
    expect(fromVisitOn(week, VISIT, TODAY)).toMatchObject({ intent: { date_from: '2026-12-04', date_to: '2026-12-09' } });
  });

  it('never refuses the earliest free times or any day: they search from the visit', () => {
    const earliest = understood('As soon as possible: Thu 3 Dec to Wed 9 Dec, any time', ['2026-12-03', '2026-12-09']);
    expect(fromVisitOn(earliest, VISIT, TODAY)).toBe(earliest);
    const anyDay = understood('Any day: Sat 28 Nov to Fri 4 Dec, evening', ['2026-11-28', '2026-12-04'], 'evening');
    expect(fromVisitOn(anyDay, VISIT, TODAY)).toBe(anyDay);
  });
});

describe('canMoveTo: which free times the visit can move to', () => {
  it('only times after the visit', () => {
    expect(canMoveTo(slot('2026-12-04T15:00:00+02:00', '2026-12-04T15:30:00+02:00'), VISIT, [])).toBe(true);
    expect(canMoveTo(slot('2026-12-04T12:00:00+02:00', '2026-12-04T12:30:00+02:00'), VISIT, [])).toBe(false);
    expect(canMoveTo(slot('2026-12-04T11:00:00+02:00', '2026-12-04T11:30:00+02:00'), VISIT, [])).toBe(false);
  });

  it('never a time when the patient has another booked visit, with any doctor', () => {
    const other: Appointment = {
      ...VISIT,
      appointment_id: 'apt_0034',
      doctor_id: 'doc_004',
      start: '2026-12-06T17:00:00+02:00',
      end: '2026-12-06T17:30:00+02:00',
    };
    const atOther = slot('2026-12-06T17:00:00+02:00', '2026-12-06T17:30:00+02:00');
    const after = slot('2026-12-06T17:30:00+02:00', '2026-12-06T18:00:00+02:00');
    expect(canMoveTo(atOther, VISIT, [VISIT, other])).toBe(false);
    expect(canMoveTo(after, VISIT, [VISIT, other])).toBe(true);
    // A cancelled visit doesn't hold its time.
    expect(canMoveTo(atOther, VISIT, [{ ...other, status: 'cancelled' }])).toBe(true);
  });
});

describe('a visit whose day has passed moves to today or later', () => {
  it('searches from today, not from the visit day', () => {
    const week = understood('Mon 7 Dec to Fri 11 Dec', ['2026-12-07', '2026-12-11']);
    expect(rescheduleSearch(week, VISIT, '2026-12-09')).toMatchObject({ date_from: '2026-12-09', date_to: '2026-12-11' });
    const earliest = understood('As soon as possible: the earliest free times', ['2026-12-10', '2026-12-16']);
    expect(rescheduleSearch(earliest, VISIT, '2026-12-09')).toMatchObject({ date_from: '2026-12-09', date_to: '2026-12-15' });
  });

  it('keeps what M1 read to today and later', () => {
    const week = understood('Mon 7 Dec to Fri 11 Dec', ['2026-12-07', '2026-12-11']);
    expect(fromVisitOn(week, VISIT, '2026-12-09')).toMatchObject({ intent: { date_from: '2026-12-09' } });
  });
});
