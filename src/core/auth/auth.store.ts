import { create } from 'zustand';
import { apiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';
import { useDevStore } from '@/dev/dev-store';
import type { UserRole } from './auth-stub';

export interface AuthUser {
  user_id: string;
  email: string;
  phone?: string | null;
  full_name: string;
  role: UserRole;
  patient_id?: string | null;
  doctor_id?: string | null;
  preferred_language: 'ar' | 'en';
  avatar_url?: string | null;
}

export interface RegisterPayload {
  full_name: string;
  email: string;
  password: string;
  phone?: string;
  date_of_birth: string;
  gender: 'male' | 'female' | 'other';
  address?: string;
  preferred_language?: 'ar' | 'en';
}

interface AuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isAuthenticated: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  quickDemoLogin: (role: UserRole) => void;
  updateProfile: (updates: { full_name?: string; phone?: string; preferred_language?: 'ar' | 'en' }) => Promise<AuthUser>;
  logout: () => void;
  /**
   * True from Sign Out until the login page opens. The page signed out from is then no place to come back to: without
   * this, the next person to sign in (the doctor after the patient) was sent back to the last one's page.
   */
  justSignedOut: boolean;
  clearSignedOut: () => void;
}

const USER_KEY = 'medassist_auth_user';
const TOKEN_KEY = 'medassist_auth_token';

export const DEMO_ACCOUNTS: Record<UserRole, { email: string; password: string; user: AuthUser }> = {
  patient: {
    email: 'patient1@clinic.medassist.local',
    password: 'Clinic@2026',
    user: {
      user_id: 'usr_pat_001',
      email: 'patient1@clinic.medassist.local',
      phone: '+201001234567',
      full_name: 'أحمد محمد التجريبي',
      role: 'patient',
      patient_id: 'pat_001',
      doctor_id: null,
      preferred_language: 'ar',
    },
  },
  doctor: {
    email: 'dr.tarek@clinic.medassist.local',
    password: 'Clinic@2026',
    user: {
      user_id: 'usr_doc_003',
      email: 'dr.tarek@clinic.medassist.local',
      phone: '+201000000001',
      full_name: 'د. طارق منصور',
      role: 'doctor',
      patient_id: null,
      doctor_id: 'doc_003',
      preferred_language: 'ar',
    },
  },
  admin: {
    email: 'admin@clinic.medassist.local',
    password: 'Clinic@2026',
    user: {
      user_id: 'usr_adm_001',
      email: 'admin@clinic.medassist.local',
      phone: '+201000000099',
      full_name: 'إدارة عيادة ميدأسيست',
      role: 'admin',
      patient_id: null,
      doctor_id: null,
      preferred_language: 'ar',
    },
  },
};

function loadInitialAuth(): { user: AuthUser | null; token: string | null } {
  try {
    const rawUser = localStorage.getItem(USER_KEY);
    const token = localStorage.getItem(TOKEN_KEY);
    if (rawUser && token) {
      const user = JSON.parse(rawUser) as AuthUser;
      useDevStore.getState().setRole(user.role);
      return { user, token };
    }
  } catch {
    // ignore
  }
  return { user: null, token: null };
}

function saveSession(user: AuthUser, token: string) {
  try {
    localStorage.setItem(USER_KEY, JSON.stringify(user));
    localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // ignore
  }
  useDevStore.getState().setRole(user.role);
}

const initial = loadInitialAuth();

export const useAuthStore = create<AuthState>((set, get) => ({
  user: initial.user,
  token: initial.token,
  isAuthenticated: Boolean(initial.user && initial.token),
  justSignedOut: false,

  login: async (email, password) => {
    try {
      const res = await apiClient.post<AuthResponse>('/api/auth/login', { email, password });
      saveSession(res.user, res.access_token);
      set({ user: res.user, token: res.access_token, isAuthenticated: true, justSignedOut: false });
      return res.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const match = Object.values(DEMO_ACCOUNTS).find(
          (acc) => acc.email.toLowerCase() === email.trim().toLowerCase() && acc.password === password
        );
        if (match) {
          const mockToken = `mock_jwt_${match.user.role}_${Date.now()}`;
          saveSession(match.user, mockToken);
          set({ user: match.user, token: mockToken, isAuthenticated: true, justSignedOut: false });
          return match.user;
        }
        throw new ApiError(401, 'INVALID_CREDENTIALS', 'البريد الإلكتروني أو كلمة المرور غير صحيحة');
      }
      throw err;
    }
  },

  register: async (payload) => {
    try {
      const res = await apiClient.post<AuthResponse>('/api/auth/register', payload);
      saveSession(res.user, res.access_token);
      set({ user: res.user, token: res.access_token, isAuthenticated: true, justSignedOut: false });
      return res.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const newUser: AuthUser = {
          user_id: `usr_${Date.now()}`,
          email: payload.email.trim().toLowerCase(),
          phone: payload.phone ?? null,
          full_name: payload.full_name.trim(),
          role: 'patient',
          patient_id: 'pat_001',
          doctor_id: null,
          preferred_language: payload.preferred_language ?? 'ar',
        };
        const mockToken = `mock_jwt_patient_${Date.now()}`;
        saveSession(newUser, mockToken);
        set({ user: newUser, token: mockToken, isAuthenticated: true, justSignedOut: false });
        return newUser;
      }
      throw err;
    }
  },

  quickDemoLogin: (role) => {
    const demo = DEMO_ACCOUNTS[role];
    const mockToken = `mock_jwt_${role}_${Date.now()}`;
    saveSession(demo.user, mockToken);
    set({ user: demo.user, token: mockToken, isAuthenticated: true, justSignedOut: false });
  },

  updateProfile: async (updates) => {
    const current = get().user;
    if (!current) throw new Error('Not authenticated');
    try {
      const res = await apiClient.put<{ user: AuthUser }>('/api/auth/profile', updates);
      saveSession(res.user, get().token ?? '');
      set({ user: res.user });
      return res.user;
    } catch (err) {
      if (err instanceof ApiError && err.status === 0) {
        const updated = { ...current, ...updates };
        saveSession(updated, get().token ?? '');
        set({ user: updated });
        return updated;
      }
      throw err;
    }
  },

  logout: () => {
    try {
      localStorage.removeItem(USER_KEY);
      localStorage.removeItem(TOKEN_KEY);
    } catch {
      // ignore
    }
    set({ user: null, token: null, isAuthenticated: false, justSignedOut: true });
  },

  clearSignedOut: () => set({ justSignedOut: false }),
}));

export function getPortalHomePath(role?: UserRole | null): string {
  if (role === 'doctor') return '/portal/doctor';
  if (role === 'admin') return '/portal/admin';
  return '/portal/patient';
}
