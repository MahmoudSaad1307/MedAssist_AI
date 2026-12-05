/**
 * Typed environment configuration
 * Validates and exposes VITE_ prefixed public build variables.
 * Never store API keys or secrets in VITE_* variables.
 */
export type AppEnvName = 'local' | 'staging' | 'production';

export interface AppEnv {
  readonly appEnv: AppEnvName;
  readonly apiBaseUrl: string;
  readonly defaultLanguage: 'en' | 'ar';
  readonly timezone: string;
  readonly isDev: boolean;
  readonly isProd: boolean;
}

function parseAppEnv(raw: unknown, isDev: boolean): AppEnvName {
  const norm = String(raw || '').trim().toLowerCase();
  if (norm === 'production' || norm === 'prod') return 'production';
  if (norm === 'staging' || norm === 'stage') return 'staging';
  return isDev ? 'local' : 'production';
}

export const env: AppEnv = {
  appEnv: parseAppEnv(import.meta.env.VITE_APP_ENV, import.meta.env.DEV),
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || (import.meta.env.PROD ? '' : 'http://localhost:8000'),
  defaultLanguage: import.meta.env.VITE_DEFAULT_LANGUAGE === 'en' ? 'en' : 'ar',
  timezone: import.meta.env.VITE_TIMEZONE || 'Africa/Cairo',
  isDev: import.meta.env.DEV,
  isProd: import.meta.env.PROD,
};
