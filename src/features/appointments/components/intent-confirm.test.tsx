import { describe, it, expect, vi, beforeAll, afterAll, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import { IntentConfirm } from './IntentConfirm';
import { appointmentsApi } from '../api/appointments.service';
import { MOCK_DOCTORS_FULL, MOCK_SPECIALTIES } from '@/features/clinic/mocks/clinic.data';
import { doctorsForSpecialty, mapClinicDoctorsToBookingDoctors } from '../models/doctor-directory';

const TEST_BOOKING_DOCTORS = mapClinicDoctorsToBookingDoctors(MOCK_DOCTORS_FULL, MOCK_SPECIALTIES);
import type { ParsedIntent, SlotItem } from '../models/appointment';

const slot = (start: string, end: string): SlotItem => ({
  slot_id: `slot_20261203_${start.replace(':', '')}_doc_003`,
  doctor_id: 'doc_003',
  doctor_name: 'Dr. Tarek Mansour',
  start: `2026-12-03T${start}:00+02:00`,
  end: `2026-12-03T${end}:00+02:00`,
});

// Dr. Tarek's free morning on Thu 3 Dec, as M2 returns it: earliest first.
const MORNING = [
  slot('09:00', '09:30'),
  slot('09:30', '10:00'),
  slot('10:00', '10:30'),
  slot('10:30', '11:00'),
  slot('11:00', '11:30'),
];

// "tomorrow at 10:00 with an internal medicine doctor", as M1 and the page read it.
const INTENT: ParsedIntent = {
  action: 'book',
  date_from: '2026-12-03',
  date_to: '2026-12-03',
  time_of_day: 'morning',
  doctor_id: 'doc_003',
  specialty: 'Internal Medicine',
};

function renderStep2({
  preferredMinutes = 600,
  slots = MORNING,
}: { preferredMinutes?: number | null; slots?: SlotItem[] } = {}) {
  vi.spyOn(appointmentsApi, 'listSlots').mockResolvedValue({ items: slots, total: slots.length });
  const onPickSlot = vi.fn();
  const onConfirm = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntentConfirm
        parsedData={{
          intent: INTENT,
          summary_text: 'Thu 3 Dec, morning, around 10:00, Internal Medicine',
          confidence: 0.99,
        }}
        initialIntent={INTENT}
        rawText="tomorrow at 10:00 with an internal medicine doctor"
        preferredMinutes={preferredMinutes}
        specialtyDoctors={doctorsForSpecialty('Internal Medicine', TEST_BOOKING_DOCTORS)}
        onConfirm={onConfirm}
        onBack={vi.fn()}
        onPickSlot={onPickSlot}
      />
    </QueryClientProvider>
  );
  return { onPickSlot, onConfirm };
}

const cardLabels = (region: HTMLElement) =>
  within(region)
    .getAllByRole('button')
    .map((button) => button.getAttribute('aria-label'));

// jsdom has no ResizeObserver, which the folded settings' Radix radio buttons and select use.
class NoResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('Step 2 offers the time the patient asked for first', () => {
  beforeAll(() => vi.stubGlobal('ResizeObserver', NoResizeObserver));
  afterAll(() => vi.unstubAllGlobals());
  beforeEach(async () => {
    await i18n.changeLanguage('en');
  });
  afterEach(() => vi.restoreAllMocks());

  it('shows the asked time on its own when it is free, booked with one button', async () => {
    const { onPickSlot } = renderStep2();

    const yourTime = await screen.findByRole('region', { name: 'Your time is free' });
    expect(yourTime).toHaveTextContent('Thu 3 Dec · 10:00 – 10:30 · Dr. Tarek Mansour');
    fireEvent.click(within(yourTime).getByRole('button', { name: 'Book this time' }));
    expect(onPickSlot).toHaveBeenCalledWith(MORNING[2], INTENT);

    // The nearest other times follow, without the one already offered.
    expect(cardLabels(screen.getByRole('region', { name: 'Other times near 10:00' }))).toEqual([
      'Book Thu 3 Dec at 09:30 with Dr. Tarek Mansour',
      'Book Thu 3 Dec at 10:30 with Dr. Tarek Mansour',
      'Book Thu 3 Dec at 09:00 with Dr. Tarek Mansour',
    ]);
  });

  it('says so when the asked time is not free, and offers the closest', async () => {
    renderStep2({ slots: MORNING.filter((item) => !item.start.includes('T10:00')) });

    expect(
      await screen.findByText("There's no free time at 10:00. These are the closest:")
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your time is free' })).not.toBeInTheDocument();
    expect(cardLabels(screen.getByRole('region', { name: 'Best times for you' }))[0]).toBe(
      'Book Thu 3 Dec at 09:30 with Dr. Tarek Mansour'
    );
  });

  it('without an exact time, offers the earliest free times', async () => {
    renderStep2({ preferredMinutes: null });

    expect(
      await screen.findByText(
        'The earliest free times first. Pick one to go straight to confirming it.'
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Your time is free' })).not.toBeInTheDocument();
    expect(cardLabels(screen.getByRole('region', { name: 'Best times for you' }))[0]).toBe(
      'Book Thu 3 Dec at 09:00 with Dr. Tarek Mansour'
    );
  });

  it("shows what was understood without M1's confidence, which is only the AI's own guess", () => {
    renderStep2();

    expect(screen.getByText('AI Intent Interpretation')).toBeInTheDocument();
    expect(screen.queryByText(/confidence|99%/i)).not.toBeInTheDocument();
  });

  it('keeps the search settings folded until asked, and says the morning comes from 10:00', async () => {
    renderStep2();
    const toggle = screen.getByRole('button', { name: 'Change dates, time or doctor' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByLabelText(/^Search From/)).not.toBeInTheDocument();

    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByLabelText(/^Search From/)).toHaveValue('2026-12-03'); // "Search From *": required
    expect(
      screen.getByText('You asked for around 10:00, so morning is chosen.')
    ).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Morning' })).toBeChecked();

    // Once the patient picks another part of the day, the note no longer applies.
    fireEvent.click(screen.getByRole('radio', { name: 'Afternoon' }));
    expect(screen.queryByText(/You asked for around 10:00/)).not.toBeInTheDocument();
  });

  it('"See all free times" opens the full list with the current search', () => {
    const { onConfirm } = renderStep2();
    fireEvent.click(screen.getByRole('button', { name: 'See all free times' }));
    expect(onConfirm).toHaveBeenCalledWith(INTENT);
  });

  it('speaks Arabic on the Arabic page', async () => {
    await i18n.changeLanguage('ar');
    renderStep2();

    expect(screen.getByRole('heading', { name: 'الخطوة ٢: تأكيد ما فهمناه' })).toBeInTheDocument();
    const yourTime = await screen.findByRole('region', { name: 'الوقت الذي طلبته متاح' });
    expect(within(yourTime).getByRole('button', { name: 'احجز هذا الموعد' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'مواعيد أخرى قريبة من 10:00' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'تغيير التاريخ أو الوقت أو الطبيب' })
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'عرض كل المواعيد المتاحة' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'تعديل الطلب' })).toBeInTheDocument();
  });
});
