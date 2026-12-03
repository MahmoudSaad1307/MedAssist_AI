import { describe, it, expect } from 'vitest';
import { appointmentsMockApi } from './appointments.mock';
import { ApiError } from '@/core/api/api-error';

describe('Appointments Mock API (M1–M6)', () => {
  it('parses booking intent successfully (M1)', async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'I want to see Dr. Sarah next Monday morning',
      language: 'en',
      today: '2026-11-04',
    });

    expect(res).toBeDefined();
    expect(res.intent.doctor_id).toBe('doc_004');
    expect(res.confidence).toBeGreaterThan(0.5);
    expect(res.intent.time_of_day).toBe('morning');
  });

  it('gives a specialty, not a doctor, when the patient asks for a kind of doctor (M1)', async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'I need a cardiologist next week',
      language: 'en',
      today: '2026-11-04',
    });

    expect(res.intent.specialty).toBe('Cardiology');
    expect(res.intent.doctor_id).toBeNull();
  });

  it("understands the clinic's Arabic specialty names that step 1's quick answers send (M1)", async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'الأسبوع القادم صباحاً. الطبيب أو التخصص: طب الأطفال وحديثي الولادة',
      language: 'ar',
      today: '2026-11-04',
    });

    expect(res.intent.specialty).toBe('Pediatrics');
  });

  it('says the understood part of the day in the summary (M1)', async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'Any time next week, any doctor',
      language: 'en',
      today: '2026-11-04',
    });

    expect(res.intent.time_of_day).toBe('any');
    expect(res.summary_text).toBe('Sat 7 Nov to Fri 13 Nov, any time');
    // Next week from Wednesday 4 November, Saturday to Friday like the real M1.
    expect([res.intent.date_from, res.intent.date_to]).toEqual(['2026-11-07', '2026-11-13']);
  });

  it('gives "any" when the text says no time, like the real M1, so step 1 asks for it', async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'I want to visit a doctor next week',
      language: 'en',
      today: '2026-11-04',
    });

    expect(res.intent.time_of_day).toBe('any');
  });

  it('starts the summary with "Any day:" for a time without a day, like the real M1 (M1)', async () => {
    const res = await appointmentsMockApi.parseIntent({
      patient_id: 'pat_001',
      text: 'I want to book with a doctor at 10 pm',
      language: 'en',
      today: '2026-11-04',
    });

    expect(res.intent.time_of_day).toBe('evening');
    expect(res.summary_text).toBe('Any day: Sat 7 Nov to Fri 13 Nov, evening, around 22:00');
  });

  it('throws INTENT_NOT_UNDERSTOOD when the text has no day and no time (M1)', async () => {
    await expect(
      appointmentsMockApi.parseIntent({
        patient_id: 'pat_001',
        text: 'I would like to see a doctor',
        language: 'en',
        today: '2026-11-04',
      })
    ).rejects.toMatchObject({ code: 'INTENT_NOT_UNDERSTOOD', status: 422 });
  });

  it('throws INVALID_INPUT if intent text is empty (M1)', async () => {
    await expect(
      appointmentsMockApi.parseIntent({
        patient_id: 'pat_001',
        text: '   ',
        language: 'en',
        today: '2026-11-04',
      })
    ).rejects.toThrow(ApiError);
  });

  it('lists slots filtered by date range and time of day (M2)', async () => {
    const res = await appointmentsMockApi.listSlots({
      date_from: '2026-11-09',
      date_to: '2026-11-15',
      time_of_day: 'morning',
      doctor_id: null,
    });

    expect(res.items.length).toBeGreaterThan(0);
    expect(res.total).toBe(res.items.length);
    expect(res.items[0]).toHaveProperty('slot_id');
    expect(res.items[0]).toHaveProperty('doctor_name');
  });

  it('creates an appointment from a free slot (M3)', async () => {
    // Pick an existing free slot
    const slots = await appointmentsMockApi.listSlots({
      date_from: '2026-11-09',
      date_to: '2026-11-15',
      time_of_day: 'any',
      doctor_id: null,
    });

    const targetSlot = slots.items[0];
    expect(targetSlot).toBeDefined();
    if (!targetSlot) return;

    const created = await appointmentsMockApi.createAppointment({
      slot_id: targetSlot.slot_id,
      patient_id: 'pat_001',
      reason_text: 'Regular diabetes follow-up',
    });

    expect(created.appointment_id).toMatch(/^apt_/);
    expect(created.status).toBe('booked');
    expect(created.doctor_name).toBe(targetSlot.doctor_name);

    // Trying to book the exact same slot again should throw SLOT_TAKEN (409)
    await expect(
      appointmentsMockApi.createAppointment({
        slot_id: targetSlot.slot_id,
        patient_id: 'pat_002',
        reason_text: 'Duplicate check',
      })
    ).rejects.toMatchObject({
      code: 'SLOT_TAKEN',
      status: 409,
    });
  });

  it('cancels an appointment and forbids duplicate cancellation (M5)', async () => {
    const apts = await appointmentsMockApi.listAppointments({
      patient_id: 'pat_001',
      status: 'booked',
    });

    expect(apts.items.length).toBeGreaterThan(0);
    const target = apts.items[0];
    expect(target).toBeDefined();
    if (!target) return;

    const cancelled = await appointmentsMockApi.cancelAppointment({
      appointment_id: target.appointment_id,
      patient_id: 'pat_001',
    });

    expect(cancelled.status).toBe('cancelled');

    // Cancelling again throws ALREADY_CANCELLED
    await expect(
      appointmentsMockApi.cancelAppointment({
        appointment_id: target.appointment_id,
        patient_id: 'pat_001',
      })
    ).rejects.toMatchObject({
      code: 'ALREADY_CANCELLED',
      status: 409,
    });
  });
});
