export type FollowupStatus = 'pending' | 'answered' | 'expired';
export type QuestionType = 'choice' | 'free';
export type InputMethod = 'choice' | 'text' | 'voice';
export type TrendDirection = 'improving' | 'same' | 'worsening' | 'unknown';
export type ApprovalStatus = 'draft' | 'approved' | 'rejected';

export interface QuestionChoice {
  value: string;
  label: string;
}

export interface FollowupQuestion {
  question_id: string;
  text: string;
  type: QuestionType;
  choices?: QuestionChoice[];
}

export interface FollowupCheckin {
  followup_id: string;
  visit_id: string;
  status: FollowupStatus;
  questions: FollowupQuestion[];
  /** The last moment to answer (contract M11). */
  expires_at: string;
}

// M11
export interface GetFollowupRequest {
  followup_id: string;
  patient_id: string;
}

// M12
export interface AnswerItem {
  question_id: string;
  input_method: InputMethod;
  choice: string | null;
  text: string | null;
  audio_url: string | null;
}

export interface SubmitFollowupRequest {
  followup_id: string;
  patient_id: string;
  language: 'ar' | 'en';
  answers: AnswerItem[];
}

export interface SubmitFollowupResponse {
  followup_id: string;
  status: 'answered';
  confirmation_message: string;
}

// M13
export interface DoctorFollowupItem {
  followup_id: string;
  patient_id: string;
  patient_name: string;
  answered_at: string | null; // null until the patient answers
  trend: TrendDirection;
  flagged: boolean;
  flag_reason: string | null;
  ai_summary: string | null; // null until the patient answers and the AI summarises
  approval_status: ApprovalStatus;
}

export interface ListDoctorFollowupsRequest {
  /** Only this doctor's patients (contract M13: required). */
  doctor_id: string;
  status?: FollowupStatus | null;
  flagged_only?: boolean;
  limit?: number;
}

export interface ListDoctorFollowupsResponse {
  items: DoctorFollowupItem[];
  total: number;
}

// S4 Approval
export interface ApprovalRequest {
  entity_type: 'followup_summary' | 'education_content';
  entity_id: string;
  decision: 'approve' | 'edit' | 'reject';
  reviewer_id: string;
  edited_fields?: Record<string, unknown> | null;
  reason?: string | null;
}

export interface ApprovalResponse {
  entity_type: string;
  entity_id: string;
  review_status: 'approved' | 'rejected';
  reviewed_by: string;
  reviewed_at: string;
}

// S6 STT Transcribe
export interface TranscribeRequest {
  audio_url: string;
  language: 'ar' | 'en';
}

export interface TranscribeResponse {
  transcript: string;
  language: 'ar' | 'en';
  duration_seconds: number;
}

