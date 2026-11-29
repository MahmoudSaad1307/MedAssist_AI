import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useDevStore } from '@/dev/dev-store';

/** UX-only guard. The gateway must enforce authorization for every real request. */
export function MedicalRecordsRoleGuard({ children }: { children: ReactNode }) {
  const role = useDevStore((state) => state.role);
  if (role !== 'doctor' && role !== 'admin') {
    return <Navigate to="/" replace state={{ accessDeniedFeature: 'medical-records' }} />;
  }
  return children;
}
