import type { ReactNode } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuthStore } from '@/core/auth/auth.store';

/** UX-only guard. The gateway enforces authorization for every real request. */
export function MedicalRecordsRoleGuard({ children }: { children: ReactNode }) {
  const role = useAuthStore((state) => state.user?.role);
  if (role !== 'doctor' && role !== 'admin') {
    return <Navigate to="/" replace state={{ accessDeniedFeature: 'medical-records' }} />;
  }
  return children;
}
