import { describe, it, expect, afterEach, vi } from 'vitest';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Routes, Route, useLocation } from 'react-router-dom';
import { ProtectedRoute } from './ProtectedRoute';
import { useAuthStore } from './auth.store';
import { apiClient } from '@/core/api/api-client';
import type { UserRole } from './types';
import LoginPage from '@/features/auth/pages/LoginPage';
import { featureRegistry } from '@/features/_registry';

/** Shows where the router ended up. */
function Where() {
  const location = useLocation();
  return <p data-testid="where">{`${location.pathname}${location.search}`}</p>;
}

function signInAs(role: UserRole) {
  useAuthStore.setState({
    user: {
      user_id: `usr_${role}`,
      email: `${role}@example.com`,
      full_name: role,
      role,
      patient_id: role === 'patient' ? 'pat_001' : null,
      doctor_id: role === 'doctor' ? 'doc_003' : null,
      preferred_language: 'ar',
    },
    isAuthenticated: true,
    isInitialized: true,
    justSignedOut: false,
  });
}

function renderAt(path: string, login: React.ReactElement = <Where />) {
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          path="/appointments"
          element={
            <ProtectedRoute allowedRoles={['patient', 'admin']}>
              <p>My appointments</p>
            </ProtectedRoute>
          }
        />
        <Route path="/login" element={login} />
        <Route path="/portal/doctor" element={<Where />} />
      </Routes>
    </MemoryRouter>
  );
}

afterEach(() => {
  cleanup();
  act(() => {
    void useAuthStore.getState().logout();
    useAuthStore.getState().clearSignedOut();
  });
});

describe('Who may open a page', () => {
  it('a visitor who is not signed in goes to the login page, which brings them back afterwards', () => {
    renderAt('/appointments');
    expect(screen.getByTestId('where')).toHaveTextContent('/login?redirect=%2Fappointments');
  });

  it("right after Sign Out the login page doesn't bring the next person back to this page", () => {
    signInAs('patient');
    void useAuthStore.getState().logout();
    renderAt('/appointments');
    expect(screen.getByTestId('where')).toHaveTextContent(/^\/login$/);
  });

  it('opening the login page ends that, so later links are remembered again', async () => {
    signInAs('patient');
    void useAuthStore.getState().logout();
    renderAt('/login', <LoginPage />);
    await waitFor(() => expect(useAuthStore.getState().justSignedOut).toBe(false));
  });

  it("the patient's appointments list is for patients (and the admin's sidebar link), not doctors", () => {
    const appointments = featureRegistry.find((feature) => feature.id === 'appointments');
    expect(appointments?.routes.find((route) => route.index)?.roles).toEqual(['patient', 'admin']);
  });

  it("a doctor opening the patient's appointments goes to the doctor's dashboard", () => {
    signInAs('doctor');
    renderAt('/appointments');
    expect(screen.getByTestId('where')).toHaveTextContent('/portal/doctor');
  });

  it('waits while session hydration is in progress instead of redirecting to login on refresh', async () => {
    act(() => {
      useAuthStore.setState({ user: null, isAuthenticated: false, isInitialized: false, isInitializing: true });
    });
    renderAt('/appointments');
    expect(screen.getByRole('status', { name: 'Loading session' })).toBeInTheDocument();
    expect(screen.queryByTestId('where')).not.toBeInTheDocument();

    await act(async () => {
      signInAs('patient');
    });
    expect(screen.getByText('My appointments')).toBeInTheDocument();
  });

  it('initializeAuth falls back to /api/auth/refresh when /api/auth/me returns 401', async () => {
    const mockUser = {
      user_id: 'usr_doc',
      email: 'dr@example.com',
      full_name: 'Dr. Test',
      role: 'doctor' as const,
      patient_id: null,
      doctor_id: 'doc_003',
      preferred_language: 'ar' as const,
    };
    const getSpy = vi.spyOn(apiClient, 'get').mockRejectedValueOnce(new Error('HTTP 401'));
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({ user: mockUser });

    await useAuthStore.getState().initializeAuth();

    expect(useAuthStore.getState().isAuthenticated).toBe(true);
    expect(useAuthStore.getState().user?.email).toBe('dr@example.com');
    getSpy.mockRestore();
    postSpy.mockRestore();
  });
});
