export type Gender = 'male' | 'female' | 'other';
export type RecordLanguage = 'ar' | 'en';
export type SummaryApprovalStatus = 'draft' | 'approved' | 'rejected';

export interface MedicalHistoryItem {
  id?: number;
  condition: string;
  diagnosed_on: string | null;
  status: 'active' | 'managed' | 'resolved';
  notes: string | null;
}

export interface MedicationItem {
  id?: number;
  name: string;
  dose: string;
  frequency: string;
  since: string | null;
  instructions: string | null;
}

export interface VisitItem {
  visit_id: string;
  doctor_id: string;
  visited_at: string;
  reason: string | null;
  summary_text: string | null;
  approval_status: SummaryApprovalStatus;
}

export interface SummarySection {
  heading: string;
  text: string;
}

export interface PatientSummary {
  summary_id: string;
  patient_id: string;
  language: RecordLanguage;
  summary: string;
  sections: SummarySection[];
  model: string;
  prompt_version: string;
  approval_status: SummaryApprovalStatus;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface Patient {
  patient_id: string;
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string | null;
  email: string | null;
  language: RecordLanguage;
  address: string | null;
  created_at: string;
  updated_at?: string;
}

export interface PatientDetail extends Patient {
  medical_history: MedicalHistoryItem[];
  medications: MedicationItem[];
  visits: VisitItem[];
  latest_summary: PatientSummary | null;
}

export interface RegisterPatientRequest {
  full_name: string;
  date_of_birth: string;
  gender: Gender;
  phone: string | null;
  email: string | null;
  language: RecordLanguage;
  address: string | null;
}

export interface ListPatientsRequest {
  search?: string | null;
  limit?: number;
}

export interface ListPatientsResponse {
  items: Patient[];
  total: number;
}

export interface GetPatientRequest {
  patient_id: string;
  language?: RecordLanguage;
}

export interface SummarizePatientRequest {
  patient_id: string;
  language: RecordLanguage;
}

export interface ReadAloudSection {
  heading: string;
  text: string;
  start_second: number;
}

export interface ReadAloudRequest {
  patient_id: string;
  language: RecordLanguage;
  speed?: number;
}

export interface ReadAloudResponse {
  patient_id: string;
  summary_id: string;
  language: RecordLanguage;
  speed: number;
  audio_url: string;
  duration_seconds: number;
  transcript: string;
  sections: ReadAloudSection[];
  reviewed_by: string | null;
  reviewed_at: string | null;
}

export interface ApproveSummaryRequest {
  entity_type: 'patient_summary';
  entity_id: string;
  decision: 'approve' | 'edit' | 'reject';
  reviewer_id: string;
  edited_fields: { summary?: string; sections?: SummarySection[] } | null;
  reason: string | null;
}

export interface ApproveSummaryResponse {
  entity_type: string;
  entity_id: string;
  review_status: 'approved' | 'rejected';
  reviewed_by: string;
  reviewed_at: string;
}

export interface DailyBriefingAgendaItem {
  appointment_id: string;
  patient_id: string;
  patient_name: string;
  doctor_id: string;
  time: string;
  reason: string;
  status: string;
}

export interface DailyBriefingAlert {
  alert_id: string;
  patient_id: string;
  patient_name: string;
  severity: 'high' | 'medium' | 'low';
  message: string;
}

export interface AddHistoryRequest {
  patient_id: string;
  condition: string;
  diagnosed_on?: string | null;
  status?: 'active' | 'managed' | 'resolved';
  notes?: string | null;
}

export interface AddMedicationRequest {
  patient_id: string;
  name: string;
  dose: string;
  frequency: string;
  since?: string | null;
  instructions?: string | null;
}

export interface AddVisitRequest {
  patient_id: string;
  reason: string;
  summary_text?: string | null;
  doctor_id?: string | null;
}

export interface UpdateHistoryRequest extends AddHistoryRequest {
  history_id: number;
}

export interface UpdateMedicationRequest extends AddMedicationRequest {
  medication_id: number;
}

export interface UpdateVisitRequest extends AddVisitRequest {
  visit_id: string;
}

export interface DeleteHistoryRequest {
  patient_id: string;
  history_id: number;
}

export interface DeleteMedicationRequest {
  patient_id: string;
  medication_id: number;
}

export interface DeleteVisitRequest {
  patient_id: string;
  visit_id: string;
}

export interface GetBriefingRequest {
  doctor_id: string;
  language: RecordLanguage;
  refresh?: boolean;
}

export interface DailyBriefing {
  briefing_id: string;
  doctor_id: string;
  doctor_name: string;
  specialty: string;
  date: string;
  language: RecordLanguage;
  summary: string;
  audio_url: string;
  audio_duration_seconds: number;
  audio_transcript: string;
  appointments_count: number;
  pending_approvals_count: number;
  agenda_items: DailyBriefingAgendaItem[];
  urgent_alerts: DailyBriefingAlert[];
  generated_at: string;
}

