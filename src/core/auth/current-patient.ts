import { useAuthStore } from './auth.store';

/**
 * The signed-in patient's id, for the pages about the patient's own appointments,
 * reminders and check-ins. Returns empty string in production when signed out.
 */
export function useCurrentPatientId(): string {
  const patientId = useAuthStore((state) => state.user?.patient_id);
  if (__MOCKS_ENABLED__) {
    return patientId || 'pat_001';
  }
  return patientId ?? '';
}
