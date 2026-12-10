import type { Page } from '@playwright/test';

export type E2eRole = 'doctor' | 'patient';
export type E2eLanguage = 'en' | 'ar';
export type E2eTheme = 'light' | 'dark';

/** Synthetic users only. These are never sent to a real gateway. */
const USERS = {
  doctor: {
    user_id: 'usr_doc_003',
    email: 'dr.tarek@clinic.medassist.local',
    full_name: 'Dr Tarek Test',
    role: 'doctor',
    patient_id: null,
    doctor_id: 'doc_003',
  },
  patient: {
    user_id: 'usr_pat_001',
    email: 'patient@clinic.medassist.local',
    full_name: 'Patient Test',
    role: 'patient',
    patient_id: 'patient_demo_001',
    doctor_id: null,
  },
} as const;

/**
 * Signs a synthetic user in for an e2e test running in `--mode test`.
 *
 * The app does not keep the session in localStorage. On boot it asks the gateway `GET /api/auth/me` (HttpOnly
 * cookie) and treats a failure as "signed out", so the route guard sends every page to /login. This helper answers
 * that one request, as the gateway would, so the real route guard and role checks still run. F1-F9 (documents and
 * labs) are served by the in-memory mock in test mode and need nothing else.
 *
 * Language and theme use the key the app really reads, `medassist_preferences_v1`.
 */
export async function signInAs(
  page: Page,
  role: E2eRole,
  language: E2eLanguage = 'en',
  theme: E2eTheme = 'light',
): Promise<void> {
  await page.addInitScript(
    ({ selectedLanguage, selectedTheme }) => {
      localStorage.setItem('medassist_preferences_v1', JSON.stringify({ language: selectedLanguage, theme: selectedTheme }));
    },
    { selectedLanguage: language, selectedTheme: theme },
  );

  const user = { ...USERS[role], preferred_language: language };

  // The API origin differs from the page origin (localhost:8000 vs localhost:3000), so the browser sends a CORS
  // preflight for this credentialed JSON request and the stub has to answer it too.
  await page.route('**/api/auth/me', async (route) => {
    const request = route.request();
    const cors = {
      'access-control-allow-origin': request.headers()['origin'] ?? 'http://localhost:3000',
      'access-control-allow-credentials': 'true',
      'access-control-allow-methods': 'GET, OPTIONS',
      'access-control-allow-headers': request.headers()['access-control-request-headers'] ?? 'content-type',
      vary: 'Origin',
    };
    if (request.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: cors });
      return;
    }
    await route.fulfill({ status: 200, contentType: 'application/json', headers: cors, body: JSON.stringify({ user }) });
  });
}
