import { useSearchParams } from 'react-router-dom';
import { useAuthStore } from '@/core/auth/auth.store';

/**
 * Which patient's documents the screen works on:
 *  1. `?patient=<id>` in the URL (a doctor opening a specific patient's records),
 *  2. the signed-in user's own patient id,
 *  3. dev/test synthetic patient when mocks are enabled.
 */
export function useActivePatientId(): string {
  const [searchParams] = useSearchParams();
  const { user } = useAuthStore();
  const resolved = searchParams.get('patient')?.trim() || user?.patient_id;
  if (resolved) return resolved;
  if (__MOCKS_ENABLED__) return 'patient_demo_001';
  return '';
}
