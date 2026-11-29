import { apiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';
import {
  MOCK_ALERTS,
  MOCK_BRANCHES,
  MOCK_DOCTORS_FULL,
  MOCK_REVIEW_QUEUE,
  MOCK_RULES,
  MOCK_SPECIALTIES,
  MOCK_TIMELINE_EVENTS,
  type ClinicBranch,
  type DoctorProfile,
  type ReviewQueueItem,
  type SafetyAlert,
  type SafetyRule,
  type Specialty,
  type TimelineEvent,
} from '../mocks/clinic.data';

async function withFallback<T>(fn: () => Promise<T>, fallback: () => T): Promise<T> {
  try {
    return await fn();
  } catch (err) {
    if (err instanceof ApiError && err.status === 0) {
      return fallback();
    }
    throw err;
  }
}

export const clinicApi = {
  getSpecialties: () =>
    withFallback(
      async () => (await apiClient.get<{ specialties: Specialty[] }>('/api/specialties')).specialties,
      () => MOCK_SPECIALTIES
    ),

  getBranches: () =>
    withFallback(
      async () => (await apiClient.get<{ branches: ClinicBranch[] }>('/api/branches')).branches,
      () => MOCK_BRANCHES
    ),

  getDoctors: (filters?: { specialty_id?: string; branch_id?: string; q?: string }) =>
    withFallback(
      async () =>
        (
          await apiClient.get<{ doctors: DoctorProfile[] }>('/api/doctors', {
            params: filters,
          })
        ).doctors,
      () => {
        let list = [...MOCK_DOCTORS_FULL];
        if (filters?.specialty_id) list = list.filter((d) => d.specialty_id === filters.specialty_id);
        if (filters?.branch_id) list = list.filter((d) => d.branch_id === filters.branch_id);
        if (filters?.q?.trim()) {
          const q = filters.q.trim().toLowerCase();
          list = list.filter(
            (d) =>
              d.full_name.toLowerCase().includes(q) ||
              d.full_name_en.toLowerCase().includes(q) ||
              d.specialty.toLowerCase().includes(q)
          );
        }
        return list;
      }
    ),

  getDoctor: (doctorId: string) =>
    withFallback(
      () => apiClient.get<DoctorProfile>(`/api/doctors/${doctorId}`),
      () => {
        const found = MOCK_DOCTORS_FULL.find((d) => d.doctor_id === doctorId);
        if (!found) throw new ApiError(404, 'DOCTOR_NOT_FOUND', 'الطبيب غير موجود');
        return found;
      }
    ),

  globalSearch: (q: string) =>
    withFallback(
      () =>
        apiClient.get<{
          query: string;
          doctors: DoctorProfile[];
          specialties: Specialty[];
          patients: Array<{ patient_id: string; full_name: string; phone?: string }>;
        }>('/api/search', { params: { q } }),
      () => {
        const norm = q.trim().toLowerCase();
        return {
          query: q,
          doctors: MOCK_DOCTORS_FULL.filter(
            (d) =>
              !norm ||
              d.full_name.toLowerCase().includes(norm) ||
              d.specialty.toLowerCase().includes(norm)
          ),
          specialties: MOCK_SPECIALTIES.filter(
            (s) => !norm || s.name_ar.toLowerCase().includes(norm) || s.name_en.toLowerCase().includes(norm)
          ),
          patients: [],
        };
      }
    ),

  getAlerts: (status?: string) =>
    withFallback(
      async () => (await apiClient.get<{ alerts: SafetyAlert[] }>('/api/alerts', { params: { status } })).alerts,
      () => (status ? MOCK_ALERTS.filter((a) => a.status === status) : MOCK_ALERTS)
    ),

  resolveAlert: (alertId: string) =>
    withFallback(
      () => apiClient.post<SafetyAlert>(`/api/alerts/${alertId}/resolve`, {}),
      () => {
        const item = MOCK_ALERTS.find((a) => a.alert_id === alertId) ?? MOCK_ALERTS[0]!;
        return { ...item, status: 'resolved' as const };
      }
    ),

  getRules: () =>
    withFallback(
      async () => (await apiClient.get<{ rules: SafetyRule[] }>('/api/rules')).rules,
      () => MOCK_RULES
    ),

  updateRule: (ruleId: string, threshold: number, is_active: boolean) =>
    withFallback(
      () => apiClient.put<SafetyRule>(`/api/rules/${ruleId}`, { threshold, is_active }),
      () => {
        const found = MOCK_RULES.find((r) => r.rule_id === ruleId) ?? MOCK_RULES[0]!;
        return { ...found, threshold, is_active };
      }
    ),

  getReviewQueue: (status?: string) =>
    withFallback(
      async () =>
        (await apiClient.get<{ items: ReviewQueueItem[] }>('/api/review-queue', { params: { status } })).items,
      () => (status ? MOCK_REVIEW_QUEUE.filter((i) => i.review_status === status) : MOCK_REVIEW_QUEUE)
    ),

  decideReviewItem: (itemId: string, decision: 'approve' | 'edit' | 'reject', edited_text?: string, reason?: string) =>
    withFallback(
      () => apiClient.post<ReviewQueueItem>(`/api/review-queue/${itemId}/decision`, { decision, edited_text, reason }),
      () => {
        const found = MOCK_REVIEW_QUEUE.find((i) => i.item_id === itemId) ?? MOCK_REVIEW_QUEUE[0]!;
        return {
          ...found,
          review_status: (decision === 'reject' ? 'rejected' : 'approved') as 'approved' | 'rejected',
        };
      }
    ),

  getPatientTimeline: (patientId: string, eventType?: string) =>
    withFallback(
      async () =>
        (
          await apiClient.get<{ patient_id: string; events: TimelineEvent[] }>(
            `/api/patients/${patientId}/timeline`,
            { params: { event_type: eventType } }
          )
        ).events,
      () =>
        eventType && eventType !== 'all'
          ? MOCK_TIMELINE_EVENTS.filter((e) => e.type === eventType)
          : MOCK_TIMELINE_EVENTS
    ),

  extractSymptoms: (patient_id: string, text: string, language = 'ar') =>
    withFallback(
      () =>
        apiClient.post<{
          patient_id: string;
          symptoms: Array<{ symptom: string; duration: string; severity: string; pattern: string }>;
          missing_information: string[];
          follow_up_questions: string[];
        }>('/api/symptoms/extract', { patient_id, text, language }),
      () => ({
        patient_id,
        symptoms: [
          {
            symptom: text.slice(0, 80),
            duration: 'غير محدد',
            severity: 'متوسطة',
            pattern: 'متكرر',
          },
        ],
        missing_information: ['المدة', 'الشدة'],
        follow_up_questions: ['منذ متى بدأت هذه الأعراض؟', 'ما مدى شدة الأعراض من ١ إلى ١٠؟'],
      })
    ),

  confirmSymptoms: (payload: {
    patient_id: string;
    confirmed_text: string;
    symptoms: Array<Record<string, unknown>>;
    vitals?: Record<string, number>;
  }) =>
    withFallback(
      () =>
        apiClient.post<{
          status: string;
          safety: { priority: string; label_ar: string; fired_rules: string[] };
          review_item_id: string;
        }>('/api/symptoms/confirm', payload),
      () => ({
        status: 'draft_saved',
        safety: {
          priority: payload.confirmed_text.includes('صدر') || payload.confirmed_text.includes('تنفس') ? 'urgent' : 'routine',
          label_ar: 'تم حفظ تقرير الأعراض كمسودة بانتظار مراجعة الطبيب',
          fired_rules: [],
        },
        review_item_id: `revq_${Date.now()}`,
      })
    ),

  generateClinicalNote: (patient_id: string, raw_notes: string) =>
    withFallback(
      () =>
        apiClient.post<{
          draft: { chief_complaint: string; history: string; vitals: string; assessment: string; plan: string };
          missing_information: string[];
        }>('/api/notes/generate', { patient_id, raw_notes, language: 'ar' }),
      () => ({
        draft: {
          chief_complaint: raw_notes.slice(0, 100),
          history: raw_notes,
          vitals: 'غير متاح في الملاحظات المدخلة',
          assessment: 'مسودة للمراجعة — التقييم النهائي يعتمد على الطبيب المعالج.',
          plan: 'بانتظار استكمال الخطة واعتماد الطبيب.',
        },
        missing_information: ['قياس ضغط الدم', 'درجة الحرارة'],
      })
    ),
};
