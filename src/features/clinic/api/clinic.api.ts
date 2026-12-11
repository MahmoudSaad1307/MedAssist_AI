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

type TimelineFilter = 'all' | 'visit' | 'lab' | 'medication';

interface TimelinePage {
  items: Array<{
    event_id: string;
    event_type: string;
    event_at: string;
    title: string;
    detail: string | null;
    status: string | null;
  }>;
  total: number;
}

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

  decideReviewItem: (
    itemId: string,
    decision: 'approve' | 'edit' | 'reject',
    edited_text?: string,
    reason?: string,
    edited_fields?: Record<string, string>
  ) => apiClient.post<ReviewQueueItem>(`/api/review-queue/${itemId}/decision`, { decision, edited_text, reason, edited_fields }),

  getPatientTimeline: async (patientId: string, eventType: TimelineFilter = 'all') => {
    const events: TimelineEvent[] = [];
    let total: number;

    do {
      const page = await apiClient.post<TimelinePage>('/api/timeline', {
        patient_id: patientId,
        audience: 'patient',
        types: eventType === 'all' ? undefined : [eventType],
        order: 'desc',
        limit: 500,
        offset: events.length,
      });
      total = page.total;
      if (page.items.length === 0) break;

      for (const item of page.items) {
        const type = item.event_type;
        events.push({
          event_id: item.event_id,
          type: type === 'lab' || type === 'medication' || type === 'alert' ? type : 'visit',
          title_ar: item.title,
          summary_ar: item.detail ?? '',
          status: item.status ?? '',
          timestamp: item.event_at,
        });
      }
    } while (events.length < total);

    return events;
  },

  extractSymptoms: (patient_id: string, text: string, language = 'ar') =>
    apiClient.post<{
      patient_id: string;
      symptoms: Array<{ symptom: string; duration: string; severity: string; pattern: string }>;
      missing_information: string[];
      follow_up_questions: string[];
    }>('/api/symptoms/extract', { patient_id, text, language }),

  confirmSymptoms: (payload: {
    patient_id: string;
    submission_id?: string;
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
