/**
 * Typed environment configuration
 * Validates and exposes VITE_ prefixed environment variables.
 */
export interface AppEnv {
  readonly apiBaseUrl: string;
  readonly apiKey: string;
  readonly defaultLanguage: 'en' | 'ar';
  readonly timezone: string;
  readonly isDev: boolean;
  readonly isProd: boolean;
}

export const env: AppEnv = {
  apiBaseUrl: import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000',
  apiKey: import.meta.env.VITE_API_KEY || '',
  defaultLanguage: (import.meta.env.VITE_DEFAULT_LANGUAGE === 'en' ? 'en' : 'ar'),
  timezone: import.meta.env.VITE_TIMEZONE || 'Africa/Cairo',
  isDev: import.meta.env.DEV,
  isProd: import.meta.env.PROD,
};

