import { useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/core/auth/auth.store';

/** Patient used by the stateful mock. It does not exist in the real database. */
export const DEMO_PATIENT_ID = 'patient_demo_001';

/**
 * Which patient's documents the screen works on:
 *  1. `?patient=<id>` in the URL (a doctor opening a specific patient's records),
 *  2. the signed-in user's own patient id,
 *  3. the synthetic demo patient (mock mode only).
 */
export function useActivePatientId(): string {
  const [searchParams] = useSearchParams();
  const { user } = useAuthStore();
  return searchParams.get('patient')?.trim() || user?.patient_id || DEMO_PATIENT_ID;
}
