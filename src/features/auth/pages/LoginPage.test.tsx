import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import LoginPage from './LoginPage';

describe('LoginPage demo accounts', () => {
  beforeEach(() => {
    usePreferencesStore.setState({ language: 'en' });
    useAuthStore.setState({
      user: null,
      isAuthenticated: false,
      isInitialized: true,
      justSignedOut: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('shows patient, doctor, and admin demo emails and passwords and fills the form on click', async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>,
    );

    expect(screen.getByText('patient1@clinic.medassist.local')).toBeVisible();
    expect(screen.getByText('dr.tarek@clinic.medassist.local')).toBeVisible();
    expect(screen.getByText('admin@yourclinic.com')).toBeVisible();
    expect(screen.getAllByText(/Clinic@2026/)).toHaveLength(2);
    expect(screen.getByText(/MedAssist#2026/)).toBeVisible();

    const useButtons = screen.getAllByRole('button', { name: 'Use' });
    expect(useButtons).toHaveLength(3);

    const adminButton = useButtons[2];
    if (!adminButton) throw new Error('Missing admin fill button');
    await user.click(adminButton);
    expect(screen.getByLabelText('Email Address')).toHaveValue('admin@yourclinic.com');
    expect(screen.getByLabelText('Password')).toHaveValue('MedAssist#2026');
  });
});
