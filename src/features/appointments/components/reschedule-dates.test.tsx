import { describe, it, expect, vi, afterEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { RescheduleFlow } from './RescheduleFlow';
import { appointmentsApi } from '../api/appointments.service';
import { ToastContext } from '@/shared/ui/use-toast';
import type { Appointment } from '../models/appointment';

const APPOINTMENT: Appointment = {
  appointment_id: 'apt_0012',
  patient_id: 'pat_001',
  doctor_id: 'doc_004',
  doctor_name: 'Dr. Sarah El-Masry',
  start: '2026-12-05T10:00:00+02:00',
  end: '2026-12-05T10:30:00+02:00',
  status: 'booked',
  reminder_at: '2026-12-04T10:00:00+02:00',
};

describe("Reschedule searches the next 14 days from the clinic's today", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('asks M2 for today to 13 days later, for the same doctor', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T23:30:00Z')); // 01:30 on 3 Dec in Cairo, still 2 Dec in UTC
    const listSlots = vi.spyOn(appointmentsApi, 'listSlots').mockReturnValue(new Promise(() => {}));
    const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

    render(
      <QueryClientProvider client={new QueryClient()}>
        <ToastContext.Provider value={{ toast }}>
          <RescheduleFlow appointment={APPOINTMENT} isOpen onClose={vi.fn()} />
        </ToastContext.Provider>
      </QueryClientProvider>
    );

    await waitFor(() => expect(listSlots).toHaveBeenCalled());
    expect(listSlots).toHaveBeenCalledWith({
      date_from: '2026-12-03',
      date_to: '2026-12-16',
      time_of_day: 'any',
      doctor_id: 'doc_004',
    });
    expect(screen.getByText('Finding alternative available slots...')).toBeInTheDocument();
  });
});
