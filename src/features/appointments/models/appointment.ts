export type AppointmentStatus = 'booked' | 'cancelled' | 'completed' | 'missed';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'any';

export interface SlotItem {
  slot_id: string;
  doctor_id: string;
  doctor_name: string;
  start: string; // ISO 8601 with +02:00
  end: string;   // ISO 8601 with +02:00
}

export interface Appointment {
  appointment_id: string;
  patient_id: string;
  doctor_id: string;
  doctor_name: string;
  start: string;
  end: string;
  status: AppointmentStatus;
  reminder_at: string;
}

// M1: appointments-parse-intent
export interface ParseIntentRequest {
  patient_id: string;
  text: string;
  language: 'ar' | 'en';
  today: string; // YYYY-MM-DD
}

export interface ParsedIntent {
  action: 'book';
  date_from: string;
  date_to: string;
  time_of_day: TimeOfDay;
  doctor_id: string | null;
  specialty: string | null;
}

export type MissingInfo = 'time_of_day' | 'doctor';

/** Optional: what the patient left out, and one question asking for it. Null when nothing is missing. */
export interface IntentFollowUp {
  missing: MissingInfo[];
  question: string;
}

export interface ParseIntentResponse {
  intent: ParsedIntent;
  summary_text: string;
  confidence: number;
  follow_up?: IntentFollowUp | null;
}

// M2: appointments-slots
export interface SlotsRequest {
  date_from: string;
  date_to: string;
  time_of_day?: TimeOfDay;
  doctor_id?: string | null;
}

export interface SlotsResponse {
  items: SlotItem[];
  total: number;
}

// M3: appointments-create
export interface CreateAppointmentRequest {
  patient_id: string;
  slot_id: string;
  reason_text?: string | null;
}

// M4: appointments-list
export interface ListAppointmentsRequest {
  patient_id: string;
  status?: AppointmentStatus | null;
}

export interface ListAppointmentsResponse {
  items: Appointment[];
  total: number;
}

// M5: appointments-cancel
export interface CancelAppointmentRequest {
  appointment_id: string;
  patient_id: string;
}

export interface CancelAppointmentResponse {
  appointment_id: string;
  status: 'cancelled';
}

// M6: appointments-reschedule
export interface RescheduleAppointmentRequest {
  appointment_id: string;
  patient_id: string;
  new_slot_id: string;
}

