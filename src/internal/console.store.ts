import { create } from 'zustand';
import { registerSandboxHeadersProvider } from '@/core/api/api-client';
import type { UserRole } from '@/core/auth/types';

export interface ConsoleState {
  unlocked: boolean;
  env: string;
  expiresAt: number | null;
  requiresPassword: boolean;
  requiresTotp: boolean;
  sandbox: boolean;
  sandboxToken: string | null;
  sandboxPersonaRole: UserRole | null;
  setSession: (session: {
    unlocked: boolean;
    env: string;
    expires_in: number;
    requires_password?: boolean;
    requires_totp?: boolean;
  }) => void;
  setSandbox: (enabled: boolean) => void;
  setSandboxPersona: (role: UserRole, token: string) => void;
  clearSandbox: () => void;
  lockLocally: () => void;
}

export const useConsoleStore = create<ConsoleState>((set) => ({
  unlocked: false,
  env: 'local',
  expiresAt: null,
  requiresPassword: false,
  requiresTotp: false,
  sandbox: false,
  sandboxToken: null,
  sandboxPersonaRole: null,

  setSession: (session) =>
    set({
      unlocked: session.unlocked,
      env: session.env,
      expiresAt: session.unlocked && session.expires_in > 0 ? Date.now() + session.expires_in * 1000 : null,
      requiresPassword: session.requires_password ?? false,
      requiresTotp: session.requires_totp ?? false,
    }),

  setSandbox: (enabled) =>
    set((state) => ({
      sandbox: enabled,
      sandboxToken: enabled ? state.sandboxToken : null,
      sandboxPersonaRole: enabled ? state.sandboxPersonaRole : null,
    })),

  setSandboxPersona: (role, token) =>
    set({
      sandbox: true,
      sandboxPersonaRole: role,
      sandboxToken: token,
    }),

  clearSandbox: () =>
    set({
      sandbox: false,
      sandboxToken: null,
      sandboxPersonaRole: null,
    }),

  lockLocally: () =>
    set({
      unlocked: false,
      expiresAt: null,
      sandbox: false,
      sandboxToken: null,
      sandboxPersonaRole: null,
    }),
}));

registerSandboxHeadersProvider(() => {
  const { unlocked, sandbox, sandboxToken } = useConsoleStore.getState();
  if (!unlocked || !sandbox) return {};
  const headers: Record<string, string> = { 'X-MedAssist-Sandbox': '1' };
  if (sandboxToken) {
    headers.Authorization = `Bearer ${sandboxToken}`;
  }
  return headers;
});
