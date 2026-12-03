import { describe, it, expect } from 'vitest';
import { bestSlots, clockText, exactSlot, partOfDay, requestedMinutes } from './best-slots';
import type { SlotItem } from './appointment';

const slot = (day: string, time: string, doctorId = 'doc_003'): SlotItem => ({
  slot_id: `slot_${day.replace(/-/g, '')}_${time.replace(':', '')}_${doctorId}`,
  doctor_id: doctorId,
  doctor_name: doctorId,
  start: `${day}T${time}:00+02:00`,
  end: `${day}T${time}:30+02:00`,
});

// As M2 returns them: earliest first.
const SLOTS: SlotItem[] = [
  slot('2026-12-01', '09:00'),
  slot('2026-12-01', '12:00', 'doc_004'),
  slot('2026-12-01', '15:30'),
  slot('2026-12-01', '16:00', 'doc_004'),
  slot('2026-12-01', '16:30'),
  slot('2026-12-02', '16:00'),
];

describe('requestedMinutes: the exact time in M1 summary_text', () => {
  it('reads the HH:MM the service writes, in English and Arabic', () => {
    expect(requestedMinutes('Tue 1 Dec, afternoon, around 16:00')).toBe(960);
    expect(requestedMinutes('الثلاثاء 1 ديسمبر، صباحًا، حوالي الساعة 09:30')).toBe(570);
  });

  it('is null when the patient gave no exact time', () => {
    expect(requestedMinutes('Mon 9 Nov to Sun 15 Nov, morning')).toBeNull();
    expect(requestedMinutes('As soon as possible: Mon 30 Nov to Sun 6 Dec, any time')).toBeNull();
    expect(requestedMinutes(undefined)).toBeNull();
  });
});

describe('bestSlots', () => {
  it('without a time, keeps the earliest three', () => {
    expect(bestSlots(SLOTS).map((s) => s.start.slice(11, 16))).toEqual(['09:00', '12:00', '15:30']);
  });

  it('puts the slots nearest the asked time first, the earliest day first when just as near', () => {
    const best = bestSlots(SLOTS, { preferredMinutes: 960 });
    expect(best.map((s) => s.start.slice(0, 16))).toEqual([
      '2026-12-01T16:00',
      '2026-12-02T16:00',
      '2026-12-01T15:30',
    ]);
  });

  it('keeps only the given doctors when there are any', () => {
    const best = bestSlots(SLOTS, { doctorIds: ['doc_004'] });
    expect(best.map((s) => s.doctor_id)).toEqual(['doc_004', 'doc_004']);
    expect(bestSlots(SLOTS, { doctorIds: [] })).toHaveLength(3);
  });

  it('returns fewer when there are fewer, and none for none', () => {
    expect(bestSlots(SLOTS.slice(0, 2))).toHaveLength(2);
    expect(bestSlots([], { preferredMinutes: 600 })).toEqual([]);
  });
});

describe('exactSlot: the time the patient asked for, when it is free', () => {
  it('finds the slot that starts exactly then, the earliest day first', () => {
    expect(exactSlot(SLOTS, { preferredMinutes: 960 })?.start).toBe('2026-12-01T16:00:00+02:00');
  });

  it('keeps to the given doctors', () => {
    expect(exactSlot(SLOTS, { preferredMinutes: 960, doctorIds: ['doc_003'] })?.start).toBe(
      '2026-12-02T16:00:00+02:00'
    );
  });

  it('is null without an exact time, or when that time is not free', () => {
    expect(exactSlot(SLOTS)).toBeNull();
    expect(exactSlot(SLOTS, { preferredMinutes: 600 })).toBeNull();
  });
});

describe('clockText and partOfDay', () => {
  it('writes minutes as HH:MM', () => {
    expect(clockText(600)).toBe('10:00');
    expect(clockText(570)).toBe('09:30');
  });

  it("splits the day like Mazen's service: before 12:00, 12:00 to 17:00, from 17:00", () => {
    expect(partOfDay(11 * 60 + 59)).toBe('morning');
    expect(partOfDay(12 * 60)).toBe('afternoon');
    expect(partOfDay(16 * 60 + 59)).toBe('afternoon');
    expect(partOfDay(17 * 60)).toBe('evening');
  });
});
