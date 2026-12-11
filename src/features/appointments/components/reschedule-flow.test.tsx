import { describe, it, expect, vi, beforeEach, afterEach, type MockInstance } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { ApiError } from '@/core/api/api-error';
import { ToastContext } from '@/shared/ui/use-toast';
import { FakeSpeechRecognition } from '@/test/fake-speech-recognition';
import { RescheduleFlow } from './RescheduleFlow';
import { appointmentsApi } from '../api/appointments.service';
import type { Appointment, ParseIntentResponse, SlotItem, TimeOfDay } from '../models/appointment';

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

/** Another visit the patient has, on Sunday at 17:00 with Dr. Sarah. */
const OTHER_VISIT: Appointment = {
  ...VISIT,
  appointment_id: 'apt_0034',
  doctor_id: 'doc_004',
  doctor_name: 'Dr. Sarah El-Masry',
  start: '2026-12-06T17:00:00+02:00',
  end: '2026-12-06T17:30:00+02:00',
};

function understood(
  summary_text: string,
  [date_from, date_to]: [string, string],
  time_of_day: TimeOfDay = 'any'
): ParseIntentResponse {
  return {
    intent: { action: 'book', date_from, date_to, time_of_day, doctor_id: null, specialty: null },
    summary_text,
    confidence: 0.9,
  };
}

const slot = (day: string, from: string, to: string): SlotItem => ({
  slot_id: `slot_${day}_${from}`,
  doctor_id: 'doc_003',
  doctor_name: 'Dr. Tarek Mansour',
  start: `${day}T${from}:00+02:00`,
  end: `${day}T${to}:00+02:00`,
});

let parse: MockInstance<typeof appointmentsApi.parseIntent>;
let listSlots: MockInstance<typeof appointmentsApi.listSlots>;
let reschedule: MockInstance<typeof appointmentsApi.rescheduleAppointment>;
const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

function openReschedule() {
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastContext.Provider value={{ toast }}>
        <RescheduleFlow appointment={VISIT} otherAppointments={[VISIT, OTHER_VISIT]} isOpen onClose={onClose} />
      </ToastContext.Provider>
    </QueryClientProvider>
  );
  return onClose;
}

/** Types when to move the visit to, as on booking step 1, and asks for free times. */
function ask(words: string) {
  fireEvent.change(screen.getByLabelText('Your new time'), { target: { value: words } });
  fireEvent.click(screen.getByRole('button', { name: 'Find free times' }));
}

/** Answers the conversation's open question, as typed. */
function answer(words: string) {
  fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: words } });
  fireEvent.click(screen.getByRole('button', { name: 'Send' }));
}

/** The text of the last request M1 was asked to read. */
const lastRead = () => parse.mock.calls[parse.mock.calls.length - 1]?.[0].text;

const offered = async () =>
  (await screen.findAllByRole('button', { name: /^Move to / })).map((button) =>
    button.getAttribute('aria-label')
  );

// The examples are early December 2026: the clinic's date is pinned before them, since a day that has passed is refused.
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-01T08:00:00Z'));
});
afterEach(() => vi.useRealTimers());

describe('Rescheduling: said or typed like booking, only to a later free time', () => {
  beforeEach(async () => {
    await i18n.changeLanguage('en');
    usePreferencesStore.getState().setLanguage('en');
    parse = vi.spyOn(appointmentsApi, 'parseIntent');
    listSlots = vi.spyOn(appointmentsApi, 'listSlots');
    reschedule = vi.spyOn(appointmentsApi, 'rescheduleAppointment');
    Object.values(toast).forEach((fn) => fn.mockClear());
  });
  afterEach(() => {
    vi.restoreAllMocks();
    FakeSpeechRecognition.remove();
  });

  it('asks when, offers the same doctor\'s free times except when the patient is busy, and moves after confirming', async () => {
    const sunday = '2026-12-06';
    parse.mockResolvedValueOnce(understood('Sun 6 Dec, evening', [sunday, sunday], 'evening'));
    listSlots.mockResolvedValue({
      items: [
        slot(sunday, '17:00', '17:30'), // the other visit is then
        slot(sunday, '17:30', '18:00'),
        slot(sunday, '18:00', '18:30'),
      ],
      total: 3,
    });
    reschedule.mockResolvedValueOnce({ ...VISIT, start: `${sunday}T17:30:00+02:00` });
    FakeSpeechRecognition.install();
    const onClose = openReschedule();

    expect(screen.getByRole('heading', { name: 'When would you like to move it to?' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Speak instead of typing' })).toBeInTheDocument();
    ask('Sunday evening');

    expect(await offered()).toEqual([
      'Move to Sun 6 Dec at 17:30 with Dr. Tarek Mansour',
      'Move to Sun 6 Dec at 18:00 with Dr. Tarek Mansour',
    ]);
    expect(listSlots).toHaveBeenCalledWith({
      date_from: sunday,
      date_to: sunday,
      time_of_day: 'evening',
      doctor_id: 'doc_003',
    });

    fireEvent.click(screen.getByRole('button', { name: 'Move to Sun 6 Dec at 17:30 with Dr. Tarek Mansour' }));
    expect(screen.getByText('Move your visit?')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Confirm New Time' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(reschedule).toHaveBeenCalledWith({
      appointment_id: 'apt_0033',
      patient_id: 'pat_001',
      new_slot_id: `slot_${sunday}_17:30`,
    });
    expect(toast.success).toHaveBeenCalledWith(
      'Appointment Rescheduled',
      'Your visit is now on Sun 6 Dec at 17:30 with Dr. Tarek Mansour.'
    );
  });

  it("never offers a time before the visit, even on the visit's own day", async () => {
    const friday = '2026-12-04';
    parse.mockResolvedValueOnce(understood('Fri 4 Dec, any time', [friday, friday]));
    listSlots.mockResolvedValue({
      items: [slot(friday, '11:00', '11:30'), slot(friday, '15:00', '15:30')],
      total: 2,
    });
    openReschedule();

    ask('Friday');
    fireEvent.click(await screen.findByRole('button', { name: 'Any time is fine' }));
    expect(await offered()).toEqual(['Move to Fri 4 Dec at 15:00 with Dr. Tarek Mansour']);
  });

  it('refuses a day before the visit at once, and the AI never reads that day again', async () => {
    parse
      .mockResolvedValueOnce(understood('Thu 3 Dec, morning', ['2026-12-03', '2026-12-03'], 'morning'))
      .mockResolvedValueOnce(understood('Sun 6 Dec, morning', ['2026-12-06', '2026-12-06'], 'morning'));
    listSlots.mockResolvedValue({ items: [slot('2026-12-06', '10:00', '10:30')], total: 1 });
    openReschedule();

    ask('Thursday morning');
    expect(
      await screen.findByText(
        /^Thursday 3 December is before your current visit \(Friday 4 December, 12:00\), and a visit can only move to a later time\. Which day would you like to come\?/
      )
    ).toBeInTheDocument();
    expect(screen.queryByText(/Got it|Great,/)).not.toBeInTheDocument();
    expect(listSlots).not.toHaveBeenCalled();

    // The morning still holds; Thursday is gone from what the AI reads.
    answer('Sunday');
    expect(await offered()).toEqual(['Move to Sun 6 Dec at 10:00 with Dr. Tarek Mansour']);
    expect(lastRead()).toBe('Visit time: in the morning. Visit day: Sunday');
  });

  it('refuses "yesterday" and "last week" at once, whatever day the AI read', async () => {
    parse
      .mockResolvedValueOnce(understood('Mon 30 Nov, evening', ['2026-11-30', '2026-11-30'], 'evening'))
      // The AI may read "last week" as a week still to come: the words are refused anyway.
      .mockResolvedValueOnce(understood('Sat 5 Dec to Fri 11 Dec', ['2026-12-05', '2026-12-11']))
      .mockResolvedValueOnce(understood('Sun 6 Dec, evening', ['2026-12-06', '2026-12-06'], 'evening'));
    listSlots.mockResolvedValue({ items: [slot('2026-12-06', '18:00', '18:30')], total: 1 });
    openReschedule();

    ask('yesterday evening');
    expect(
      await screen.findByText(
        /^Monday 30 November has already passed, so I can only look from today on\. Which day would you like to come\?/
      )
    ).toBeInTheDocument();

    answer('last week');
    expect(
      await screen.findByText(/^That day has already passed, so I can only look from today on\./)
    ).toBeInTheDocument();
    expect(listSlots).not.toHaveBeenCalled();

    // The evening still holds; neither past day is read again.
    answer('Sunday');
    expect(await offered()).toEqual(['Move to Sun 6 Dec at 18:00 with Dr. Tarek Mansour']);
    expect(lastRead()).toBe('Visit time: in the evening. Visit day: Sunday');
  });

  it('refuses an earlier day given as an answer too, and asks for another day', async () => {
    parse
      .mockResolvedValueOnce(
        understood('Any day: Sat 5 Dec to Fri 11 Dec, evening', ['2026-12-05', '2026-12-11'], 'evening')
      )
      .mockResolvedValueOnce(understood('Thu 3 Dec, evening', ['2026-12-03', '2026-12-03'], 'evening'))
      .mockResolvedValueOnce(understood('Mon 7 Dec, evening', ['2026-12-07', '2026-12-07'], 'evening'));
    listSlots.mockResolvedValue({ items: [slot('2026-12-07', '18:00', '18:30')], total: 1 });
    openReschedule();

    ask('In the evening');
    await screen.findByText(/Which day would you like to come\?/);
    answer('Thursday');
    expect(
      await screen.findByText(/^Thursday 3 December is before your current visit \(Friday 4 December, 12:00\)/)
    ).toBeInTheDocument();

    answer('Monday');
    expect(await offered()).toEqual(['Move to Mon 7 Dec at 18:00 with Dr. Tarek Mansour']);
    expect(lastRead()).toBe('In the evening. Visit day: Monday');
  });

  it('"As soon as possible" looks from the day of the visit', async () => {
    parse.mockResolvedValueOnce(
      understood('As soon as possible: Thu 3 Dec to Wed 9 Dec, any time', ['2026-12-03', '2026-12-09'])
    );
    listSlots.mockResolvedValue({ items: [], total: 0 });
    openReschedule();

    ask('As soon as possible');
    fireEvent.click(await screen.findByRole('button', { name: 'Any time is fine' }));
    expect(await screen.findByText('The earliest free times after your current visit')).toBeInTheDocument();
    await waitFor(() =>
      expect(listSlots).toHaveBeenCalledWith({
        date_from: '2026-12-04',
        date_to: '2026-12-10',
        time_of_day: 'any',
        doctor_id: 'doc_003',
      })
    );
  });

  it('goes back to the free times when someone else books the chosen one first', async () => {
    const saturday = '2026-12-05';
    parse.mockResolvedValueOnce(understood('Sat 5 Dec, morning', [saturday, saturday], 'morning'));
    listSlots.mockResolvedValue({ items: [slot(saturday, '09:00', '09:30')], total: 1 });
    reschedule.mockRejectedValueOnce(new ApiError(409, 'SLOT_TAKEN', 'Slot already taken'));
    openReschedule();

    ask('Saturday morning');
    fireEvent.click(
      await screen.findByRole('button', { name: 'Move to Sat 5 Dec at 09:00 with Dr. Tarek Mansour' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Confirm New Time' }));

    expect(
      await screen.findByText('Someone else just booked that time. Please pick another one.')
    ).toBeInTheDocument();
    expect(screen.queryByText('Move your visit?')).not.toBeInTheDocument();
  });
});
