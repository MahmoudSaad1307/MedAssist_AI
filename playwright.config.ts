import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 2,
  reporter: 'list',
  expect: {
    timeout: 10000,
  },
  use: {
    baseURL: 'http://localhost:3000',
    locale: 'en-US',
    trace: 'on-first-retry',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: {
    // `--mode test` makes the lab and document endpoints (F1-F9) use their mock data; in the default dev mode they
    // call the real gateway, which has no demo documents. Stop any `npm run dev` that is already running first:
    // reuseExistingServer would reuse it and ignore this mode.
    command: 'npm run dev -- --mode test',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    // The app defaults to Arabic when VITE_DEFAULT_LANGUAGE is unset; the smoke tests assert English text.
    env: { VITE_DEFAULT_LANGUAGE: 'en' },
    timeout: 30000,
  },
});
