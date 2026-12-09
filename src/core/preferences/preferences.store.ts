import { create } from 'zustand';
import { env } from '@/core/config/env';

export type AppTheme = 'light' | 'dark' | 'system';
export type AppLanguage = 'en' | 'ar';

const STORAGE_KEY = 'medassist_preferences_v1';

interface PreferencesState {
  language: AppLanguage;
  theme: AppTheme;
  setLanguage: (lang: AppLanguage) => void;
  setTheme: (theme: AppTheme) => void;
}

function getSavedPreferences(): Partial<Pick<PreferencesState, 'language' | 'theme'>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // ignore storage errors
  }
  return {};
}

function persistPreferences(state: Pick<PreferencesState, 'language' | 'theme'>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function applyThemeClass(theme: AppTheme) {
  const root = document.documentElement;
  const isDark =
    theme === 'dark' ||
    (theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  if (isDark) {
    root.classList.add('dark');
  } else {
    root.classList.remove('dark');
  }
}

const saved = getSavedPreferences();

export const usePreferencesStore = create<PreferencesState>((set, get) => ({
  language: saved.language ?? env.defaultLanguage,
  theme: saved.theme ?? 'light',

  setLanguage: (language) => {
    set({ language });
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    persistPreferences({ language, theme: get().theme });
  },

  setTheme: (theme) => {
    set({ theme });
    applyThemeClass(theme);
    persistPreferences({ language: get().language, theme });
  },
}));
