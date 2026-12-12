import type { PatientsApi } from './patients.api';
import type {
  Patient,
  PatientDetail,
  PatientSummary,
  RegisterPatientRequest,
  ListPatientsRequest,
  ListPatientsResponse,
  GetPatientRequest,
  SummarizePatientRequest,
  ReadAloudRequest,
  ReadAloudResponse,
  ApproveSummaryRequest,
  ApproveSummaryResponse,
  AddHistoryRequest,
  AddMedicationRequest,
  AddVisitRequest,
  UpdateHistoryRequest,
  UpdateMedicationRequest,
  UpdateVisitRequest,
  DeleteHistoryRequest,
  DeleteMedicationRequest,
  DeleteVisitRequest,
  MedicalHistoryItem,
  MedicationItem,
  VisitItem,
  GetBriefingRequest,
  DailyBriefing,
} from '../models/patient';
import { INITIAL_PATIENTS, INITIAL_SUMMARIES } from '../mocks/patients.data';
import { ApiError } from '@/core/api/api-error';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';

let patientsStore: PatientDetail[] = INITIAL_PATIENTS.map((p) => ({ ...p }));
let summariesStore: Record<string, PatientSummary> = { ...INITIAL_SUMMARIES };
const reviewedEntities = new Set<string>(['patient_summary:sum_pat_001_ar', 'patient_summary:sum_pat_001_en']);

export function resetPatientsMockStore(): void {
  patientsStore = INITIAL_PATIENTS.map((p) => ({ ...p }));
  summariesStore = { ...INITIAL_SUMMARIES };
  reviewedEntities.clear();
  reviewedEntities.add('patient_summary:sum_pat_001_ar');
  reviewedEntities.add('patient_summary:sum_pat_001_en');
}

function getLatestSummaryForPatient(patientId: string, lang: 'ar' | 'en'): PatientSummary | null {
  const matches = Object.values(summariesStore).filter(
    (s) => s.patient_id === patientId && s.language === lang
  );
  if (matches.length === 0) return null;
  matches.sort((a, b) => b.created_at.localeCompare(a.created_at));
  return matches[0] ?? null;
}

export const patientsMockApi: PatientsApi = {
  async registerPatient(req: RegisterPatientRequest): Promise<Patient> {
    if (!req.full_name || req.full_name.trim().length < 2) {
      throw new ApiError(400, 'INVALID_INPUT', 'full_name is required');
    }
    if (!req.date_of_birth || !/^\d{4}-\d{2}-\d{2}$/.test(req.date_of_birth)) {
      throw new ApiError(400, 'INVALID_INPUT', 'date_of_birth must be YYYY-MM-DD');
    }
    if (!['male', 'female', 'other'].includes(req.gender)) {
      throw new ApiError(400, 'INVALID_INPUT', 'gender must be male, female, or other');
    }
    if (!['ar', 'en'].includes(req.language)) {
      throw new ApiError(400, 'INVALID_INPUT', 'language must be ar or en');
    }

    const nextNum = patientsStore.length + 1;
    const patientId = `pat_${nextNum.toString().padStart(3, '0')}`;
    const nowStr = '2026-11-12T09:00:00+02:00';

    const newPatient: PatientDetail = {
      patient_id: patientId,
      full_name: req.full_name.trim(),
      date_of_birth: req.date_of_birth,
      gender: req.gender,
      phone: req.phone?.trim() || null,
      email: req.email?.trim() || null,
      language: req.language,
      address: req.address?.trim() || null,
      created_at: nowStr,
      updated_at: nowStr,
      medical_history: [],
      medications: [],
      visits: [],
      latest_summary: null,
    };

    patientsStore = [newPatient, ...patientsStore];
    return {
      patient_id: newPatient.patient_id,
      full_name: newPatient.full_name,
      date_of_birth: newPatient.date_of_birth,
      gender: newPatient.gender,
      phone: newPatient.phone,
      email: newPatient.email,
      language: newPatient.language,
      address: newPatient.address,
      created_at: newPatient.created_at,
      updated_at: newPatient.updated_at,
    };
  },

  async listPatients(req?: ListPatientsRequest): Promise<ListPatientsResponse> {
    const limit = req?.limit ?? 50;
    if (limit < 1 || limit > 100) {
      throw new ApiError(400, 'INVALID_INPUT', 'limit must be between 1 and 100');
    }

    let filtered = [...patientsStore];
    if (req?.search && req.search.trim().length > 0) {
      const q = req.search.trim().toLowerCase();
      filtered = filtered.filter(
        (p) =>
          p.full_name.toLowerCase().includes(q) ||
          p.patient_id.toLowerCase().includes(q) ||
          (p.phone && p.phone.includes(q))
      );
    }

    const items: Patient[] = filtered.slice(0, limit).map((p) => ({
      patient_id: p.patient_id,
      full_name: p.full_name,
      date_of_birth: p.date_of_birth,
      gender: p.gender,
      phone: p.phone,
      email: p.email,
      language: p.language,
      address: p.address,
      created_at: p.created_at,
      updated_at: p.updated_at,
    }));

    return {
      items,
      total: items.length,
    };
  },

  async getPatient(req: GetPatientRequest): Promise<PatientDetail> {
    if (!req.patient_id || req.patient_id.trim().length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'patient_id is required');
    }

    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }

    const lang = req.language ?? found.language;
    const latestSummary = getLatestSummaryForPatient(found.patient_id, lang);

    return {
      ...found,
      medical_history: found.medical_history.map((h, i) => ({ ...h, id: h.id ?? i + 1 })),
      medications: found.medications.map((m, i) => ({ ...m, id: m.id ?? i + 1 })),
      latest_summary: latestSummary ? { ...latestSummary } : null,
    };
  },

  async addMedicalHistory(req: AddHistoryRequest): Promise<MedicalHistoryItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    if (!req.condition || !req.condition.trim()) {
      throw new ApiError(400, 'INVALID_INPUT', 'condition is required');
    }
    const nextId = Math.max(0, ...found.medical_history.map((h, i) => h.id ?? i + 1)) + 1;
    const item: MedicalHistoryItem = {
      id: nextId,
      condition: req.condition.trim(),
      diagnosed_on: req.diagnosed_on || null,
      status: req.status ?? 'active',
      notes: req.notes?.trim() || null,
    };
    found.medical_history = [item, ...found.medical_history];
    return item;
  },

  async updateMedicalHistory(req: UpdateHistoryRequest): Promise<MedicalHistoryItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const withIds: MedicalHistoryItem[] = found.medical_history.map((h, i) => ({ ...h, id: h.id ?? i + 1 }));
    const idx = withIds.findIndex((h) => h.id === req.history_id);
    if (idx < 0) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Medical history entry not found');
    }
    const updated: MedicalHistoryItem = {
      id: req.history_id,
      condition: req.condition.trim(),
      diagnosed_on: req.diagnosed_on || null,
      status: req.status ?? 'active',
      notes: req.notes?.trim() || null,
    };
    withIds[idx] = updated;
    found.medical_history = withIds;
    return updated;
  },

  async deleteMedicalHistory(req: DeleteHistoryRequest): Promise<void> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const withIds: MedicalHistoryItem[] = found.medical_history.map((h, i) => ({ ...h, id: h.id ?? i + 1 }));
    const next = withIds.filter((h) => h.id !== req.history_id);
    if (next.length === withIds.length) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Medical history entry not found');
    }
    found.medical_history = next;
  },

  async addMedication(req: AddMedicationRequest): Promise<MedicationItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    if (!req.name?.trim() || !req.dose?.trim() || !req.frequency?.trim()) {
      throw new ApiError(400, 'INVALID_INPUT', 'name, dose, and frequency are required');
    }
    const nextId = Math.max(0, ...found.medications.map((m, i) => m.id ?? i + 1)) + 1;
    const item: MedicationItem = {
      id: nextId,
      name: req.name.trim(),
      dose: req.dose.trim(),
      frequency: req.frequency.trim(),
      since: req.since || null,
      instructions: req.instructions?.trim() || null,
    };
    found.medications = [item, ...found.medications];
    return item;
  },

  async updateMedication(req: UpdateMedicationRequest): Promise<MedicationItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const withIds: MedicationItem[] = found.medications.map((m, i) => ({ ...m, id: m.id ?? i + 1 }));
    const idx = withIds.findIndex((m) => m.id === req.medication_id);
    if (idx < 0) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Medication entry not found');
    }
    const updated: MedicationItem = {
      id: req.medication_id,
      name: req.name.trim(),
      dose: req.dose.trim(),
      frequency: req.frequency.trim(),
      since: req.since || null,
      instructions: req.instructions?.trim() || null,
    };
    withIds[idx] = updated;
    found.medications = withIds;
    return updated;
  },

  async deleteMedication(req: DeleteMedicationRequest): Promise<void> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const withIds: MedicationItem[] = found.medications.map((m, i) => ({ ...m, id: m.id ?? i + 1 }));
    const next = withIds.filter((m) => m.id !== req.medication_id);
    if (next.length === withIds.length) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Medication entry not found');
    }
    found.medications = next;
  },

  async addVisit(req: AddVisitRequest): Promise<VisitItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    if (!req.reason?.trim()) {
      throw new ApiError(400, 'INVALID_INPUT', 'reason is required');
    }
    const item: VisitItem = {
      visit_id: `vis_${Date.now().toString(36)}`,
      doctor_id: req.doctor_id ?? 'doc_003',
      visited_at: new Date().toISOString(),
      reason: req.reason.trim(),
      summary_text: req.summary_text?.trim() || null,
      approval_status: 'approved',
    };
    found.visits = [item, ...found.visits];
    return item;
  },

  async updateVisit(req: UpdateVisitRequest): Promise<VisitItem> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const idx = found.visits.findIndex((v) => v.visit_id === req.visit_id);
    if (idx < 0 || !found.visits[idx]) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Visit entry not found');
    }
    const updated: VisitItem = {
      ...found.visits[idx],
      reason: req.reason.trim(),
      summary_text: req.summary_text?.trim() || null,
    };
    found.visits[idx] = updated;
    return updated;
  },

  async deleteVisit(req: DeleteVisitRequest): Promise<void> {
    const found = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!found) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }
    const next = found.visits.filter((v) => v.visit_id !== req.visit_id);
    if (next.length === found.visits.length) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Visit entry not found');
    }
    found.visits = next;
  },

  async summarizePatient(req: SummarizePatientRequest): Promise<PatientSummary> {
    if (!req.patient_id || req.patient_id.trim().length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'patient_id is required');
    }
    if (!['ar', 'en'].includes(req.language)) {
      throw new ApiError(400, 'INVALID_INPUT', 'language must be ar or en');
    }

    const pat = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!pat) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }

    const isAr = req.language === 'ar';
    const condNames = pat.medical_history.map((c) => c.condition).join('، ');
    const medNames = pat.medications.map((m) => `${m.name} (${m.dose})`).join('، ');

    const summaryId = `sum_${pat.patient_id}_${req.language}_${Date.now().toString(36)}`;
    const nowStr = '2026-11-12T10:05:00+02:00';

    const newSummary: PatientSummary = {
      summary_id: summaryId,
      patient_id: pat.patient_id,
      language: req.language,
      summary: isAr
        ? `ملخص طبي مبسط (مسودة): يتضمن سجل المريض ${condNames || 'عدم وجود أمراض مزمنة مسجلة'}. هذا الملخص مبني حصرياً على بيانات السجل وبانتظار اعتماد الطبيب.`
        : `Plain-language record summary (Draft): Patient record includes ${condNames || 'no chronic conditions recorded'}. Grounded strictly in chart data and awaiting clinician review.`,
      sections: [
        {
          heading: isAr ? 'الحالات الطبية المسجلة' : 'Recorded Medical Conditions',
          text: condNames || (isAr ? 'لا توجد حالات مزمنة مسجلة حالياً.' : 'No chronic conditions currently recorded.'),
        },
        {
          heading: isAr ? 'الخطة الدوائية الحالية' : 'Current Medications',
          text: medNames
            ? isAr
              ? `يرجى الالتزام بتعليمات الطبيب بشأن الأدوية المسجلة: ${medNames}.`
              : `Continue prescribed regimen: ${medNames}.`
            : isAr
              ? 'لا توجد أدوية نشطة مسجلة.'
              : 'No active medications recorded.',
        },
      ],
      model: 'qwen2.5:7b',
      prompt_version: 'summary_v1',
      approval_status: 'draft',
      reviewed_by: null,
      reviewed_at: null,
      created_at: nowStr,
    };

    summariesStore[summaryId] = newSummary;
    return { ...newSummary };
  },

  async approveSummary(req: ApproveSummaryRequest): Promise<ApproveSummaryResponse> {
    if (!req.entity_id || !req.reviewer_id) {
      throw new ApiError(400, 'INVALID_INPUT', 'entity_id and reviewer_id are required');
    }
    if (!['approve', 'edit', 'reject'].includes(req.decision)) {
      throw new ApiError(400, 'INVALID_INPUT', 'decision must be approve, edit, or reject');
    }
    if (req.decision === 'reject' && (!req.reason || req.reason.trim().length === 0)) {
      throw new ApiError(400, 'INVALID_INPUT', 'reason is required when rejecting');
    }

    const target = summariesStore[req.entity_id];
    if (!target) {
      throw new ApiError(404, 'ENTITY_NOT_FOUND', 'Summary entity not found');
    }

    const key = `patient_summary:${req.entity_id}`;
    if (reviewedEntities.has(key) || target.approval_status !== 'draft') {
      throw new ApiError(409, 'ALREADY_REVIEWED', 'This summary has already been reviewed');
    }

    const reviewStatus = req.decision === 'reject' ? 'rejected' : 'approved';
    const reviewedAt = '2026-11-12T10:15:00+02:00';

    if (req.decision === 'edit' && req.edited_fields) {
      if (req.edited_fields.summary) {
        target.summary = req.edited_fields.summary;
      }
      if (req.edited_fields.sections) {
        target.sections = req.edited_fields.sections;
      }
    }

    target.approval_status = reviewStatus;
    target.reviewed_by = req.reviewer_id;
    target.reviewed_at = reviewedAt;
    reviewedEntities.add(key);

    return {
      entity_type: 'patient_summary',
      entity_id: req.entity_id,
      review_status: reviewStatus,
      reviewed_by: req.reviewer_id,
      reviewed_at: reviewedAt,
    };
  },

  async generateReadAloud(req: ReadAloudRequest): Promise<ReadAloudResponse> {
    if (!req.patient_id) {
      throw new ApiError(400, 'INVALID_INPUT', 'patient_id is required');
    }
    if (!['ar', 'en'].includes(req.language)) {
      throw new ApiError(400, 'INVALID_INPUT', 'language must be ar or en');
    }

    const pat = patientsStore.find((p) => p.patient_id === req.patient_id);
    if (!pat) {
      throw new ApiError(404, 'PATIENT_NOT_FOUND', 'Patient not found');
    }

    const speed = req.speed ?? 1.0;
    if (speed < 0.75 || speed > 2.0) {
      throw new ApiError(400, 'INVALID_INPUT', 'speed must be between 0.75 and 2.0');
    }

    const summaryDoc = getLatestSummaryForPatient(req.patient_id, req.language);
    if (!summaryDoc || summaryDoc.approval_status !== 'approved') {
      throw new ApiError(
        403,
        'CONTENT_NOT_APPROVED',
        'This medical record summary is awaiting doctor approval before audio playback is enabled.'
      );
    }

    let currentSec = 0;
    const timedSections = summaryDoc.sections.map((s) => {
      const start = Number(currentSec.toFixed(1));
      const wordCount = Math.max(4, `${s.heading} ${s.text}`.split(/\s+/).length);
      const sectionDuration = Math.max(2.5, wordCount / (2.6 * speed));
      currentSec += sectionDuration + 0.4;
      return {
        heading: s.heading,
        text: s.text,
        start_second: start,
      };
    });

    const totalDuration = Number(Math.max(6.0, currentSec).toFixed(1));
    const rawTranscript = summaryDoc.sections.map((s) => `${s.heading}. ${s.text}`).join('\n\n');
    const transcript = formatBilingualMedicineTranscript(rawTranscript);

    return {
      patient_id: req.patient_id,
      summary_id: summaryDoc.summary_id,
      language: req.language,
      speed,
      audio_url: `http://localhost:8000/audio/readaloud_${req.patient_id}_${req.language}.wav`,
      duration_seconds: totalDuration,
      transcript,
      sections: timedSections,
      reviewed_by: summaryDoc.reviewed_by,
      reviewed_at: summaryDoc.reviewed_at,
    };
  },

  async getDailyBriefing(req: GetBriefingRequest): Promise<DailyBriefing> {
    if (!req.doctor_id) {
      throw new ApiError(400, 'INVALID_INPUT', 'doctor_id is required');
    }
    if (!['ar', 'en'].includes(req.language)) {
      throw new ApiError(400, 'INVALID_INPUT', 'language must be ar or en');
    }

    const isAr = req.language === 'ar';
    const pendingDraftsCount = Object.values(summariesStore).filter(
      (s) => s.approval_status === 'draft'
    ).length;

    const narrative = isAr
      ? `صباح الخير د. طارق منصور التجريبي. لديك اليوم 3 مواعيد مجدولة في العيادة، وعدد ${pendingDraftsCount} مسودات ملخصات ذكاء اصطناعي بانتظار المراجعة والاعتماد. يرجى مراجعة خطة دواء Metformin HCl للحالة الأولى وخطة دواء Levothyroxine Sodium للحالة الثانية.`
      : `Good morning Dr. Tarek Mansour. You have 3 scheduled clinic appointments today and ${pendingDraftsCount} AI record summary drafts awaiting your review. Please check the Metformin HCl and Levothyroxine Sodium treatment plans.`;

    return {
      briefing_id: `brf_2026-11-12_${req.doctor_id}_${req.language}`,
      doctor_id: req.doctor_id,
      doctor_name: 'د. طارق منصور التجريبي',
      specialty: 'الباطنة العامة',
      date: '2026-11-12',
      language: req.language,
      summary: narrative,
      audio_url: `http://localhost:8000/audio/briefing_${req.doctor_id}_${req.language}.wav`,
      audio_duration_seconds: 14.5,
      audio_transcript: formatBilingualMedicineTranscript(narrative),
      appointments_count: 3,
      pending_approvals_count: pendingDraftsCount,
      agenda_items: [
        {
          appointment_id: 'apt_0001',
          patient_id: 'pat_001',
          patient_name: 'أحمد محمد التجريبي',
          doctor_id: req.doctor_id,
          time: '09:00',
          reason: isAr
            ? 'متابعة السكري وضغط الدم الربع سنوية ومراجعة جرعة Metformin HCl'
            : 'Quarterly Diabetes & Blood Pressure Check (Metformin HCl review)',
          status: 'booked',
        },
        {
          appointment_id: 'apt_0002',
          patient_id: 'pat_002',
          patient_name: 'مريم حسن التجريبية',
          doctor_id: req.doctor_id,
          time: '10:30',
          reason: isAr
            ? 'مراجعة تحاليل الغدة الدرقية وجرعة Levothyroxine Sodium'
            : 'Thyroid TSH Lab Review (Levothyroxine Sodium)',
          status: 'booked',
        },
        {
          appointment_id: 'apt_0003',
          patient_id: 'pat_003',
          patient_name: 'خالد محمود التجريبي',
          doctor_id: req.doctor_id,
          time: '13:00',
          reason: isAr
            ? 'تقييم أعراض الربو الموسمي وجاهزية بخاخ Salbutamol Inhaler'
            : 'Seasonal Asthma Assessment (Salbutamol Inhaler)',
          status: 'booked',
        },
      ],
      urgent_alerts: [
        {
          alert_id: 'alt_001',
          patient_id: 'pat_001',
          patient_name: 'أحمد محمد التجريبي',
          severity: 'high',
          message: isAr
            ? 'أبلغ المريض عن استمرار الألم ليلاً ويحتاج لمراجعة جرعة Metformin HCl.'
            : 'Patient reported persistent nocturnal pain requiring review of Metformin HCl.',
        },
      ],
      generated_at: '2026-11-12T07:00:00+02:00',
    };
  },
};

