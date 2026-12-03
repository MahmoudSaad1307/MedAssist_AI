import { useAuthStore } from './auth.store';

/** The demo patient (synthetic data), for accounts without a patient record, such as the admin's. */
export const DEMO_PATIENT_ID = 'pat_001';

/**
 * The signed-in patient's id, for the pages about the patient's own appointments, reminders and check-ins.
 * Those pages used to send the demo patient's id every time, so with real accounts every patient would have seen and
 * booked as pat_001.
 */
export function useCurrentPatientId(): string {
  return useAuthStore((state) => state.user?.patient_id) || DEMO_PATIENT_ID;
}
