import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, render, renderHook, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { ToastContext } from '@/shared/ui/use-toast';
import { useAuthStore, type AuthUser } from './auth.store';
import { useCurrentPatientId } from './current-patient';
import MyAppointmentsPage from '@/features/appointments/pages/MyAppointmentsPage';
import { BookingConfirm } from '@/features/appointments/components/BookingConfirm';
import { appointmentsApi } from '@/features/appointments/api/appointments.service';
import RemindersCenterPage from '@/features/reminders/pages/RemindersCenterPage';
import { remindersApi } from '@/features/reminders/api/reminders.service';

/** A signed-in patient who is not the demo patient. */
const PATIENT: AuthUser = {
  user_id: 'usr_pat_007',
  email: 'patient7@example.local',
  full_name: 'Test Patient Seven',
  role: 'patient',
  patient_id: 'pat_007',
  doctor_id: null,
  preferred_language: 'en',
};

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

function renderWithProviders(ui: React.ReactElement) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastContext.Provider value={{ toast }}>
        <MemoryRouter>{ui}</MemoryRouter>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  usePreferencesStore.getState().setLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
  // jsdom has none. The fade-in wrapper (ScrollAnimation) needs it: report every block as on screen.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
  );
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAuthStore.setState({ user: null });
});

describe('Whose data the patient pages use', () => {
  it("is the signed-in patient's; accounts without a patient record (the admin) and no account use the demo patient", () => {
    act(() => {
      useAuthStore.setState({ user: PATIENT });
    });
    expect(renderHook(() => useCurrentPatientId()).result.current).toBe('pat_007');

    act(() => {
      useAuthStore.setState({ user: { ...PATIENT, role: 'admin', patient_id: null } });
    });
    expect(renderHook(() => useCurrentPatientId()).result.current).toBe('pat_001');

    act(() => {
      useAuthStore.setState({ user: null });
    });
    expect(renderHook(() => useCurrentPatientId()).result.current).toBe('pat_001');
  });

  it("My Appointments lists the signed-in patient's appointments", async () => {
    useAuthStore.setState({ user: PATIENT });
    const list = vi.spyOn(appointmentsApi, 'listAppointments').mockResolvedValue({ items: [], total: 0 });
    renderWithProviders(<MyAppointmentsPage />);
    await waitFor(() => expect(list).toHaveBeenCalledWith(expect.objectContaining({ patient_id: 'pat_007' })));
    await act(async () => {
      await Promise.resolve();
    });
  });

  it('booking books for the signed-in patient, without asking for a visit reason', async () => {
    useAuthStore.setState({ user: PATIENT });
    const create = vi.spyOn(appointmentsApi, 'createAppointment').mockResolvedValue({
      appointment_id: 'apt_0100',
      patient_id: 'pat_007',
      doctor_id: 'doc_003',
      doctor_name: 'Dr. Tarek Mansour',
      start: '2026-12-10T09:00:00+02:00',
      end: '2026-12-10T09:30:00+02:00',
      status: 'booked',
      reminder_at: '2026-12-09T09:00:00+02:00',
    });
    renderWithProviders(
      <BookingConfirm
        slot={{
          slot_id: 'slot_20261210_0900_doc_003',
          doctor_id: 'doc_003',
          doctor_name: 'Dr. Tarek Mansour',
          start: '2026-12-10T09:00:00+02:00',
          end: '2026-12-10T09:30:00+02:00',
        }}
        onSuccess={vi.fn()}
        onBackToSlots={vi.fn()}
      />
    );
    expect(screen.queryByLabelText(/Reason for visit/)).not.toBeInTheDocument();
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /Confirm & Book Appointment/ }));
    });
    await waitFor(() =>
      expect(create).toHaveBeenCalledWith({ patient_id: 'pat_007', slot_id: 'slot_20261210_0900_doc_003' })
    );
  });

  it("the Reminders page shows the signed-in patient's reminders and settings", async () => {
    useAuthStore.setState({ user: PATIENT });
    const list = vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({ items: [], total: 0 });
    const preferences = vi.spyOn(remindersApi, 'getPreferences').mockResolvedValue({
      patient_id: 'pat_007',
      format: 'text',
      times: ['09:00'],
      language: 'en',
      updated_at: null,
    });
    renderWithProviders(<RemindersCenterPage />);
    await waitFor(() => expect(list).toHaveBeenCalledWith({ patient_id: 'pat_007', limit: 50 }));
    await waitFor(() => expect(preferences).toHaveBeenCalledWith('pat_007'));
  });
});
