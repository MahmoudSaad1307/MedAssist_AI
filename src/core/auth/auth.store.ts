import { create } from 'zustand';
import { apiClient, registerUnauthorizedHandler } from '@/core/api/api-client';
import { queryClient } from '@/app/query-client';
import type { AuthUser, RegisterPayload, UserRole } from './types';

export type { AuthUser, RegisterPayload, UserRole };

interface AuthResponse {
  user: AuthUser;
}

interface AuthState {
  user: AuthUser | null;
  isAuthenticated: boolean;
  isInitialized: boolean;
  isInitializing: boolean;
  initializeAuth: () => Promise<void>;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  updateProfile: (updates: {
    full_name?: string;
    phone?: string;
    preferred_language?: 'ar' | 'en';
  }) => Promise<AuthUser>;
  logout: () => Promise<void>;
  /**
   * True from Sign Out until the login page opens. The page signed out from is then no place to come back to: without
   * this, the next person to sign in (the doctor after the patient) was sent back to the last one's page.
   */
  justSignedOut: boolean;
  clearSignedOut: () => void;
}

let initPromise: Promise<void> | null = null;

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isAuthenticated: false,
  isInitialized: false,
  isInitializing: false,
  justSignedOut: false,

  initializeAuth: async () => {
    if (initPromise) return initPromise;
    set({ isInitializing: true });
    initPromise = (async () => {
      try {
        try {
          const res = await apiClient.get<{ user: AuthUser }>('/api/auth/me', {
            skipAuthRefresh: true,
            timeoutMs: 30000,
          });
          set({
            user: res.user,
            isAuthenticated: true,
            isInitialized: true,
            isInitializing: false,
          });
          return;
        } catch {
          // Access cookie may have expired while refresh cookie (7d) is still valid.
          const refreshed = await apiClient.post<AuthResponse>(
            '/api/auth/refresh',
            {},
            { skipAuthRefresh: true, timeoutMs: 30000 }
          );
          set({
            user: refreshed.user,
            isAuthenticated: true,
            isInitialized: true,
            isInitializing: false,
          });
        }
      } catch {
        set({
          user: null,
          isAuthenticated: false,
          isInitialized: true,
          isInitializing: false,
        });
      } finally {
        initPromise = null;
      }
    })();
    return initPromise;
  },

  login: async (email, password) => {
    const res = await apiClient.post<AuthResponse>('/api/auth/login', { email, password });
    set({
      user: res.user,
      isAuthenticated: true,
      isInitialized: true,
      isInitializing: false,
      justSignedOut: false,
    });
    return res.user;
  },

  register: async (payload) => {
    const res = await apiClient.post<AuthResponse>('/api/auth/register', payload);
    set({
      user: res.user,
      isAuthenticated: true,
      isInitialized: true,
      isInitializing: false,
      justSignedOut: false,
    });
    return res.user;
  },

  updateProfile: async (updates) => {
    const current = get().user;
    if (!current) throw new Error('Not authenticated');
    const res = await apiClient.put<{ user: AuthUser }>('/api/auth/profile', updates);
    set({ user: res.user });
    return res.user;
  },

  logout: async () => {
    queryClient.clear();
    set({
      user: null,
      isAuthenticated: false,
      isInitialized: true,
      isInitializing: false,
      justSignedOut: true,
    });
    try {
      await apiClient.post('/api/auth/logout', {}, { skipAuthRefresh: true });
    } catch {
      // ignore network error on best-effort cookie revocation
    }
  },

  clearSignedOut: () => set({ justSignedOut: false }),
}));

registerUnauthorizedHandler(() => {
  queryClient.clear();
  useAuthStore.setState({
    user: null,
    isAuthenticated: false,
    isInitialized: true,
    isInitializing: false,
  });
});

export function getPortalHomePath(role?: UserRole | null): string {
  if (role === 'doctor') return '/portal/doctor';
  if (role === 'admin') return '/portal/admin';
  return '/portal/patient';
}
