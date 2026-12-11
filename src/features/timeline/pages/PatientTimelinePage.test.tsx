import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import PatientTimelinePage from './PatientTimelinePage';

afterEach(() => {
  cleanup();
  document.cookie = 'ma_csrf=; Max-Age=0; Path=/';
  useAuthStore.setState(useAuthStore.getInitialState());
  usePreferencesStore.setState(usePreferencesStore.getInitialState());
});

it('loads K2 pages and sends the selected filter in the POST body', async () => {
  useAuthStore.setState({
    user: {
      user_id: 'patient-user',
      patient_id: 'pat_001',
      email: 'patient@example.test',
      full_name: 'Test Patient',
      role: 'patient',
      preferred_language: 'en',
    },
  });
  usePreferencesStore.setState({ language: 'en' });
  document.cookie = 'ma_csrf=timeline-test; Path=/';

  const lab = {
    event_id: 'lab:1',
    event_type: 'lab',
    event_at: '2026-12-10T09:00:00+02:00',
    title: 'Lab result',
    detail: 'Result recorded',
    status: 'normal',
  };
  const appointment = {
    event_id: 'appointment:1',
    event_type: 'appointment',
    event_at: '2026-12-11T09:00:00+02:00',
    title: 'Upcoming appointment',
    detail: null,
    status: 'scheduled',
  };
  const fetchMock = vi.spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ items: [appointment], total: 2 }))
    .mockResolvedValueOnce(Response.json({ items: [lab], total: 2 }))
    .mockResolvedValueOnce(Response.json({ items: [lab], total: 1 }));

  await act(async () => {
    render(<PatientTimelinePage />);
  });
  expect(screen.getByText('Upcoming appointment')).toBeVisible();
  expect(screen.getByText('Result recorded')).toBeVisible();

  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Labs' }));
  });
  expect(screen.getByText('Lab result')).toBeVisible();
  expect(screen.queryByText('Upcoming appointment')).toBeNull();

  const request = { patient_id: 'pat_001', audience: 'patient', order: 'desc', limit: 500 };
  for (const [url, options] of fetchMock.mock.calls) {
    expect(url).toMatch(/\/api\/timeline$/);
    expect(options).toMatchObject({ method: 'POST', credentials: 'include' });
    expect(new Headers(options?.headers).get('X-CSRF-Token')).toBe('timeline-test');
  }
  expect(fetchMock.mock.calls.map(([, options]) => JSON.parse(String(options?.body)))).toEqual([
    { ...request, offset: 0 },
    { ...request, offset: 1 },
    { ...request, types: ['lab'], offset: 0 },
  ]);
});
