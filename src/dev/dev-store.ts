import { create } from 'zustand';
import type { UserRole } from '@/core/auth/auth-stub';
import { env } from '@/core/config/env';

export type AppTheme = 'light' | 'dark' | 'system';
export type AppLanguage = 'en' | 'ar';
export type EndpointMode = 'mock' | 'real';

interface DevStoreState {
  role: UserRole;
  language: AppLanguage;
  theme: AppTheme;
  isDevPanelOpen: boolean;
  latencyMs: number;
  forcedErrorCode: string | null;
  endpointModes: Record<string, EndpointMode>;

  // Actions
  setRole: (role: UserRole) => void;
  setLanguage: (lang: AppLanguage) => void;
  setTheme: (theme: AppTheme) => void;
  toggleDevPanel: () => void;
  setDevPanelOpen: (open: boolean) => void;
  setLatencyMs: (ms: number) => void;
  setForcedErrorCode: (code: string | null) => void;
  setEndpointMode: (endpointId: string, mode: EndpointMode) => void;
  /** Every endpoint in the routing table to the same mode, e.g. all real. */
  setAllEndpointModes: (mode: EndpointMode) => void;
  resetEndpointsToDefault: () => void;
}

const STORAGE_KEY = 'medassist_dev_settings_v2';

const defaultEndpointModes: Record<string, EndpointMode> = {
  P1: 'real',
  P2: 'real',
  P3: 'real',
  P4: 'real',
  P5: 'real',
  S1: 'real',
  S2: 'real',
  S3: 'real',
  S4: 'real',
  S5: 'real',
  M1: 'real',
  M2: 'real',
  M3: 'real',
  M4: 'real',
  M5: 'real',
  M6: 'real',
  M7: 'real',
  M8: 'real',
  M9: 'real',
  M10: 'real',
  M11: 'real',
  M12: 'real',
  M13: 'real',
  N1: 'real',
  N2: 'real',
  N3: 'real',
  N4: 'real',
  N5: 'real',
  N6: 'real',
  N7: 'real',
  N8: 'real',
  N9: 'real',
  N10: 'real',
  S6: 'mock',
};

function getSavedSettings(): Partial<DevStoreState> {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      return JSON.parse(raw);
    }
  } catch {
    // fallback on error
  }
  return {};
}

function persistSettings(state: Partial<DevStoreState>) {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        role: state.role,
        language: state.language,
        theme: state.theme,
        latencyMs: state.latencyMs,
        endpointModes: state.endpointModes,
      })
    );
  } catch {
    // ignore storage errors
  }
}

const saved = getSavedSettings();

export const useDevStore = create<DevStoreState>((set, get) => ({
  role: saved.role ?? 'patient',
  language: saved.language ?? env.defaultLanguage,
  theme: saved.theme ?? 'light',
  isDevPanelOpen: false,
  latencyMs: saved.latencyMs ?? 450,
  forcedErrorCode: null,
  endpointModes: saved.endpointModes ?? { ...defaultEndpointModes },

  setRole: (role) => {
    set({ role });
    persistSettings({ ...get(), role });
  },

  setLanguage: (language) => {
    set({ language });
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    persistSettings({ ...get(), language });
  },

  setTheme: (theme) => {
    set({ theme });
    applyThemeClass(theme);
    persistSettings({ ...get(), theme });
  },

  toggleDevPanel: () => set((state) => ({ isDevPanelOpen: !state.isDevPanelOpen })),
  setDevPanelOpen: (open) => set({ isDevPanelOpen: open }),

  setLatencyMs: (latencyMs) => {
    set({ latencyMs });
    persistSettings({ ...get(), latencyMs });
  },

  setForcedErrorCode: (forcedErrorCode) => set({ forcedErrorCode }),

  setEndpointMode: (endpointId, mode) => {
    const newModes = { ...get().endpointModes, [endpointId]: mode };
    set({ endpointModes: newModes });
    persistSettings({ ...get(), endpointModes: newModes });
  },

  setAllEndpointModes: (mode) => {
    const ids = Object.keys({ ...defaultEndpointModes, ...get().endpointModes });
    const newModes: Record<string, EndpointMode> = Object.fromEntries(ids.map((id) => [id, mode]));
    set({ endpointModes: newModes });
    persistSettings({ ...get(), endpointModes: newModes });
  },

  resetEndpointsToDefault: () => {
    set({ endpointModes: { ...defaultEndpointModes }, forcedErrorCode: null, latencyMs: 450 });
    persistSettings({ ...get(), endpointModes: { ...defaultEndpointModes } });
  },
}));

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

