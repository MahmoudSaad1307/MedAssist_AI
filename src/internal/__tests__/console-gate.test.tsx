import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, render, screen, waitFor, fireEvent } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import '@/core/i18n/i18n';
import { getActiveSandboxHeaders } from '@/core/api/api-client';
import { useAuthStore } from '@/core/auth/auth.store';
import { ConsoleGate } from '../ConsoleGate';
import { consoleApi } from '../console.api';
import { useConsoleStore } from '../console.store';

describe('Internal Console Gate (/internal)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    useConsoleStore.getState().lockLocally();
    if (typeof globalThis.IntersectionObserver === 'undefined') {
      globalThis.IntersectionObserver = class IntersectionObserver {
        observe() {}
        unobserve() {}
        disconnect() {}
        takeRecords() {
          return [];
        }
        root = null;
        rootMargin = '';
        thresholds = [];
      } as unknown as typeof IntersectionObserver;
    }
  });

  it('redirects unauthenticated users to /login?redirect=/internal', () => {
    useAuthStore.setState({ user: null, isAuthenticated: false, isInitialized: true });

    render(
      <MemoryRouter initialEntries={['/internal']}>
        <Routes>
          <Route path="/internal" element={<ConsoleGate />} />
          <Route path="/login" element={<div>Login Page Redirected</div>} />
        </Routes>
      </MemoryRouter>
    );

    expect(screen.getByText('Login Page Redirected')).toBeInTheDocument();
  });

  it('renders 404 NotFound for non-admin users (doctor/patient)', () => {
    useAuthStore.setState({
      user: {
        user_id: 'usr_doc',
        email: 'doc@clinic.local',
        role: 'doctor',
        full_name: 'Dr Test',
        preferred_language: 'en',
      },
      isAuthenticated: true,
      isInitialized: true,
    });

    render(
      <MemoryRouter initialEntries={['/internal']}>
        <ConsoleGate />
      </MemoryRouter>
    );

    expect(screen.getByText(/404/i)).toBeInTheDocument();
  });

  it('allows admin to unlock with password and toggles X-MedAssist-Sandbox header', async () => {
    useAuthStore.setState({
      user: {
        user_id: 'usr_adm',
        email: 'adm@clinic.local',
        role: 'admin',
        full_name: 'Admin Test',
        preferred_language: 'en',
      },
      isAuthenticated: true,
      isInitialized: true,
    });

    vi.spyOn(consoleApi, 'getSession').mockResolvedValue({
      unlocked: false,
      env: 'local',
      expires_in: 0,
      requires_password: true,
      requires_totp: false,
    });
    vi.spyOn(consoleApi, 'unlock').mockResolvedValue({
      unlocked: true,
      expires_in: 1800,
      env: 'local',
    });
    vi.spyOn(consoleApi, 'getHealth').mockResolvedValue({
      env: 'local',
      is_production: false,
      timestamp: '2026-12-05T12:00:00Z',
      database: { mode: 'memory', ok: true },
      storage: { mode: 'memory', phi_bucket: 'phi', public_bucket: 'pub' },
      mazen: { configured: false, ok: false },
      ai: { ai_mode: 'local', tts_mode: 'local', knowledge_mode: 'local', model_name: 'test', llm_configured: false },
    });

    render(
      <MemoryRouter initialEntries={['/internal']}>
        <ConsoleGate />
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByText('Internal Operations Console')).toBeInTheDocument();
    });

    await act(async () => {
      fireEvent.change(screen.getByLabelText(/Console Password/i), { target: { value: 'SecretPass123' } });
      fireEvent.click(screen.getByRole('button', { name: /Unlock Internal Console/i }));
    });

    await waitFor(() => {
      expect(screen.getByText('INTERNAL CONSOLE')).toBeInTheDocument();
      expect(screen.getByText('Service & Infrastructure Health')).toBeInTheDocument();
    });

    expect(getActiveSandboxHeaders()).toEqual({});
    act(() => {
      useConsoleStore.getState().setSandbox(true);
    });
    expect(getActiveSandboxHeaders()).toEqual({ 'X-MedAssist-Sandbox': '1' });
  });
});
