export type ReminderFormat = 'text' | 'visual' | 'audio';
/** The contract's statuses (M9). "Taken" and "Confirm" answers make a reminder 'acknowledged'. */
export type ReminderStatus = 'pending' | 'sent' | 'acknowledged' | 'snoozed' | 'dismissed';
export type ReminderIcon = 'pill' | 'calendar' | 'heart' | 'clipboard';
export type ReminderType = 'medication' | 'appointment' | 'followup' | 'general';
export type ReminderAction = 'taken' | 'snooze' | 'dismiss' | 'confirm';
export type SnoozeMinutes = 5 | 10 | 15 | 30 | 60;

export interface ReminderPreferences {
  patient_id: string;
  format: ReminderFormat;
  times: string[]; // HH:MM
  language: 'ar' | 'en';
  updated_at?: string | null;
}

export interface UpdatePreferencesRequest {
  patient_id: string;
  format: ReminderFormat;
  times: string[];
  language: 'ar' | 'en';
}

export interface ReminderItem {
  reminder_id: string;
  type: ReminderType;
  /**
   * What the reminder is about (contract 0.3): the check-in (fu_…) for a follow-up reminder, the appointment (apt_…)
   * for an appointment reminder, null for medication.
   */
  source_id: string | null;
  format: ReminderFormat;
  scheduled_at: string;
  status: ReminderStatus;
  lock_screen_text: string;
  title: string;
  body_text: string;
  icon: ReminderIcon;
  audio?: {
    url: string;
    transcript: string;
  } | null;
  actions: ReminderAction[];
}

export interface ListRemindersRequest {
  patient_id: string;
  status?: ReminderStatus | null;
  limit?: number;
}

export interface ListRemindersResponse {
  items: ReminderItem[];
  total: number;
}

export interface AckReminderRequest {
  reminder_id: string;
  patient_id: string;
  action: ReminderAction;
  snooze_minutes?: SnoozeMinutes | null;
}

export interface AckReminderResponse {
  reminder_id: string;
  status: ReminderStatus;
  snoozed_until?: string | null;
}

