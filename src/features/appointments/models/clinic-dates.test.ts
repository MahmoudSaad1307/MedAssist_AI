import { describe, it, expect } from 'vitest';
import { addDays, clinicToday } from './clinic-dates';

describe("clinicToday: the clinic's date, not the UTC date", () => {
  it('is already the next day in Cairo after midnight, while UTC is still on the day before', () => {
    expect(clinicToday(new Date('2026-12-02T23:30:00Z'))).toBe('2026-12-03'); // 01:30 in Cairo
  });

  it('is still the same day just before midnight in Cairo', () => {
    expect(clinicToday(new Date('2026-12-02T21:59:00Z'))).toBe('2026-12-02'); // 23:59 in Cairo
  });

  it("follows Egypt's summer time (UTC+3)", () => {
    expect(clinicToday(new Date('2026-07-15T21:30:00Z'))).toBe('2026-07-16'); // 00:30 in Cairo
  });
});

describe('addDays', () => {
  it('counts calendar days across months and years', () => {
    expect(addDays('2026-12-03', 13)).toBe('2026-12-16');
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(addDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});
