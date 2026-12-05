import { afterEach, describe, expect, it } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { useDevStore } from '@/dev/dev-store';
import { MedicalRecordsRoleGuard } from './MedicalRecordsRoleGuard';

function RedirectState() {
  const location = useLocation();
  return <p>{location.pathname}:{String((location.state as { accessDeniedFeature?: string } | null)?.accessDeniedFeature ?? '')}</p>;
}

describe('MedicalRecordsRoleGuard', () => {
  afterEach(() => { act(() => useDevStore.setState({ role: 'doctor' })); });

  it('redirects a patient to the local access-denied state', async () => {
    useDevStore.setState({ role: 'patient' });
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
    useDevStore.setState({ role: 'admin' });
    render(
      <MemoryRouter initialEntries={['/medical-records/lab-review']}>
        <Routes><Route path="/medical-records/lab-review" element={<MedicalRecordsRoleGuard><p>Private lab review</p></MedicalRecordsRoleGuard>} /></Routes>
      </MemoryRouter>
    );
    expect(screen.getByText('Private lab review')).toBeInTheDocument();
  });
});
