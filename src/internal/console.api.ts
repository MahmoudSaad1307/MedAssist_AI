import { apiClient } from '@/core/api/api-client';
import type { AuthUser, UserRole } from '@/core/auth/types';

export interface ConsoleSessionResponse {
  unlocked: boolean;
  env: string;
  expires_in: number;
  requires_password: boolean;
  requires_totp: boolean;
}

export interface InternalFlags {
  tts_enabled: boolean;
  uploads_enabled: boolean;
  maintenance_banner: string;
  ai_provider: string;
}

export interface SandboxPersonaInfo {
  sub: string;
  role: UserRole;
  email: string;
  full_name: string;
  patient_id: string | null;
  doctor_id: string | null;
  preferred_language: 'ar' | 'en';
}

export interface InternalHealthResponse {
  env: string;
  is_production: boolean;
  timestamp: string;
  database: {
    mode: string;
    ok: boolean;
    latency_ms?: number;
    error?: string;
    pool?: Record<string, unknown>;
  };
  storage: {
    mode: string;
    phi_bucket: string;
    public_bucket: string;
  };
  mazen: {
    configured: boolean;
    ok: boolean;
    status_code?: number;
    latency_ms?: number;
    error?: string;
  };
  ai: {
    ai_mode: string;
    tts_mode: string;
    knowledge_mode: string;
    model_name: string;
    llm_configured: boolean;
  };
}

export interface JobRecord {
  document_id: string;
  kind: 'medical_document' | 'knowledge_document';
  status: string;
  processing_step?: string | null;
  category?: string | null;
  topic?: string | null;
  error_message?: string | null;
  uploaded_at?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
}

export interface AuditEventRecord {
  audit_id: string;
  actor: string;
  action: string;
  workflow_id: string;
  entity_type?: string | null;
  entity_id?: string | null;
  model?: string | null;
  prompt_version?: string | null;
  logged_at: string;
}

export const consoleApi = {
  getSession: () =>
    apiClient.get<ConsoleSessionResponse>('/api/internal/session', { skipSandbox: true }),

  unlock: (password: string, totp?: string) =>
    apiClient.post<{ unlocked: boolean; expires_in: number; env: string }>(
      '/api/internal/unlock',
      { password, totp: totp?.trim() || undefined },
      { skipSandbox: true }
    ),

  lock: () =>
    apiClient.post<{ unlocked: boolean }>('/api/internal/lock', {}, { skipSandbox: true }),

  getHealth: () =>
    apiClient.get<InternalHealthResponse>('/api/internal/health', { skipSandbox: true }),

  getConfig: () =>
    apiClient.get<{ config: Record<string, unknown>; sandbox_personas: SandboxPersonaInfo[] }>(
      '/api/internal/config',
      { skipSandbox: true }
    ),

  getFlags: () =>
    apiClient.get<{ flags: InternalFlags }>('/api/internal/flags', { skipSandbox: true }),

  updateFlags: (flags: Partial<InternalFlags>) =>
    apiClient.put<{ flags: InternalFlags }>('/api/internal/flags', flags, { skipSandbox: true }),

  resetSandbox: () =>
    apiClient.post<{ schema: string; status: string }>(
      '/api/internal/sandbox/reset',
      {},
      { skipSandbox: true, timeoutMs: 30000 }
    ),

  issueSandboxPersona: (role: UserRole) =>
    apiClient.post<{ access_token: string; token_type: string; schema: string; user: AuthUser }>(
      '/api/internal/sandbox/persona',
      { role },
      { skipSandbox: true }
    ),

  triggerEndVisit: (payload: { patient_id?: string; doctor_id?: string; notes?: string }) =>
    apiClient.post('/api/internal/sandbox/end-visit', payload, { skipSandbox: true }),

  triggerFireReminder: (payload: { patient_id?: string; priority?: 'routine' | 'elevated' | 'urgent'; message?: string }) =>
    apiClient.post('/api/internal/sandbox/fire-reminder', payload, { skipSandbox: true }),

  triggerBriefing: (payload: { doctor_id?: string; language?: 'ar' | 'en' }) =>
    apiClient.post('/api/internal/sandbox/generate-briefing', payload, { skipSandbox: true, timeoutMs: 30000 }),

  listJobs: () =>
    apiClient.get<{ medical_documents: JobRecord[]; knowledge_documents: JobRecord[] }>(
      '/api/internal/jobs',
      { skipSandbox: true }
    ),

  sweepJobs: (max_age_minutes = 15) =>
    apiClient.post<{ medical_documents_reset: number; knowledge_documents_reset: number }>(
      '/api/internal/jobs/sweep',
      { max_age_minutes },
      { skipSandbox: true }
    ),

  retryJob: (documentId: string) =>
    apiClient.post<{ status: string; kind: string; document_id: string }>(
      `/api/internal/jobs/${encodeURIComponent(documentId)}/retry`,
      {},
      { skipSandbox: true }
    ),

  listAiRuns: (workflow_id?: string) =>
    apiClient.get<{ runs: AuditEventRecord[] }>('/api/internal/ai-runs', {
      params: workflow_id ? { workflow_id } : undefined,
      skipSandbox: true,
    }),

  listAudit: (filters?: { actor?: string; action?: string; workflow_id?: string; limit?: number }) =>
    apiClient.get<{ events: AuditEventRecord[]; total: number }>('/api/internal/audit', {
      params: filters,
      skipSandbox: true,
    }),
};
