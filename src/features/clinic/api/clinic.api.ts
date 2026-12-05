import { apiClient } from '@/core/api/api-client';
import type {
  ClinicBranch,
  DoctorProfile,
  ReviewQueueItem,
  SafetyAlert,
  SafetyRule,
  Specialty,
  TimelineEvent,
} from '../mocks/clinic.data';

export const clinicApi = {
  getSpecialties: async () =>
    (await apiClient.get<{ specialties: Specialty[] }>('/api/specialties')).specialties,

  getBranches: async () =>
    (await apiClient.get<{ branches: ClinicBranch[] }>('/api/branches')).branches,

  getDoctors: async (filters?: { specialty_id?: string; branch_id?: string; q?: string }) =>
    (await apiClient.get<{ doctors: DoctorProfile[] }>('/api/doctors', { params: filters })).doctors,

  getDoctor: (doctorId: string) =>
    apiClient.get<DoctorProfile>(`/api/doctors/${doctorId}`),

  globalSearch: (q: string) =>
    apiClient.get<{
      query: string;
      doctors: DoctorProfile[];
      specialties: Specialty[];
      patients: Array<{ patient_id: string; full_name: string; phone?: string }>;
    }>('/api/search', { params: { q } }),

  getAlerts: async (status?: string) =>
    (await apiClient.get<{ alerts: SafetyAlert[] }>('/api/alerts', { params: { status } })).alerts,

  resolveAlert: (alertId: string) =>
    apiClient.post<SafetyAlert>(`/api/alerts/${alertId}/resolve`, {}),

  getRules: async () =>
    (await apiClient.get<{ rules: SafetyRule[] }>('/api/rules')).rules,

  updateRule: (ruleId: string, threshold: number, is_active: boolean) =>
    apiClient.put<SafetyRule>(`/api/rules/${ruleId}`, { threshold, is_active }),

  getReviewQueue: async (status?: string) =>
    (await apiClient.get<{ items: ReviewQueueItem[] }>('/api/review-queue', { params: { status } })).items,

  decideReviewItem: (itemId: string, decision: 'approve' | 'edit' | 'reject', edited_text?: string, reason?: string) =>
    apiClient.post<ReviewQueueItem>(`/api/review-queue/${itemId}/decision`, { decision, edited_text, reason }),

  getPatientTimeline: async (patientId: string, eventType?: string) =>
    (
      await apiClient.get<{ patient_id: string; events: TimelineEvent[] }>(
        `/api/patients/${patientId}/timeline`,
        { params: { event_type: eventType } }
      )
    ).events,

  extractSymptoms: (patient_id: string, text: string, language = 'ar') =>
    apiClient.post<{
      patient_id: string;
      symptoms: Array<{ symptom: string; duration: string; severity: string; pattern: string }>;
      missing_information: string[];
      follow_up_questions: string[];
    }>('/api/symptoms/extract', { patient_id, text, language }),

  confirmSymptoms: (payload: {
    patient_id: string;
    confirmed_text: string;
    symptoms: Array<Record<string, unknown>>;
    vitals?: Record<string, number>;
  }) =>
    apiClient.post<{
      status: string;
      safety: { priority: string; label_ar: string; fired_rules: string[] };
      review_item_id: string;
    }>('/api/symptoms/confirm', payload),

  generateClinicalNote: (patient_id: string, raw_notes: string) =>
    apiClient.post<{
      draft: { chief_complaint: string; history: string; vitals: string; assessment: string; plan: string };
      missing_information: string[];
    }>('/api/notes/generate', { patient_id, raw_notes, language: 'ar' }),
};
