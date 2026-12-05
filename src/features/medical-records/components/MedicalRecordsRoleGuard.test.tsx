import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useAuthStore, type AuthUser } from '@/core/auth/auth.store';
import { MedicalRecordsRoleGuard } from './MedicalRecordsRoleGuard';

const userWithRole = (role: AuthUser['role']): AuthUser => ({
  user_id: `usr_${role}`,
  email: `${role}@medassist.local`,
  full_name: role,
  role,
  patient_id: role === 'patient' ? 'pat_test' : null,
  doctor_id: role === 'doctor' ? 'doc_test' : null,
  preferred_language: 'en',
});

function RedirectState() {
  const location = useLocation();
  return <p>{location.pathname}:{String((location.state as { accessDeniedFeature?: string } | null)?.accessDeniedFeature ?? '')}</p>;
}

describe('MedicalRecordsRoleGuard', () => {
  afterEach(() => { act(() => useAuthStore.setState({ user: null })); });

  it('redirects a patient to the local access-denied state', async () => {
    useAuthStore.setState({ user: userWithRole('patient') });
    render(
      <MemoryRouter initialEntries={['/medical-records/lab-review']}>
        <Routes>
          <Route path="/medical-records/lab-review" element={<MedicalRecordsRoleGuard><p>Private lab review</p></MedicalRecordsRoleGuard>} />
          <Route path="/" element={<RedirectState />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByText('/:medical-records')).toBeInTheDocument();
    expect(screen.queryByText('Private lab review')).not.toBeInTheDocument();
  });

  it('allows doctors and administrators', () => {
    useAuthStore.setState({ user: userWithRole('admin') });
    render(
      <MemoryRouter initialEntries={['/medical-records/lab-review']}>
        <Routes><Route path="/medical-records/lab-review" element={<MedicalRecordsRoleGuard><p>Private lab review</p></MedicalRecordsRoleGuard>} /></Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Private lab review')).toBeInTheDocument();
  });
});
