import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { AppointmentCard } from './AppointmentCard';
import type { Appointment } from '../models/appointment';

const VISIT: Appointment = {
  appointment_id: 'apt_0034',
  patient_id: 'pat_001',
  doctor_id: 'doc_003',
  doctor_name: 'Dr. Tarek Mansour',
  start: '2026-12-04T12:00:00+02:00',
  end: '2026-12-04T12:30:00+02:00',
  status: 'booked',
  reminder_at: '2026-12-03T12:00:00+02:00',
};

describe("The card's 24-hour reminder line", () => {
  beforeEach(() => {
    usePreferencesStore.getState().setLanguage('en');
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-03T00:30:00+02:00')); // just after midnight on Thursday 3 December
  });
  afterEach(() => vi.useRealTimers());

  it('is shown while the reminder is still to come', () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppointmentCard appointment={VISIT} />
      </QueryClientProvider>
    );
    expect(screen.getByText(/^Automated 24h reminder scheduled for: Thu, 3 Dec 2026 at 12:00$/)).toBeInTheDocument();
  });

  it('is left out once its time has passed: a visit booked less than a day ahead', () => {
    const today = {
      ...VISIT,
      appointment_id: 'apt_0033',
      start: '2026-12-03T12:00:00+02:00',
      end: '2026-12-03T12:30:00+02:00',
      reminder_at: '2026-12-02T12:00:00+02:00',
    };
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AppointmentCard appointment={today} />
      </QueryClientProvider>
    );
    expect(screen.queryByText(/Automated 24h reminder/)).not.toBeInTheDocument();
  });
});
