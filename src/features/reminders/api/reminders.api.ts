import type {
  ReminderPreferences,
  UpdatePreferencesRequest,
  ListRemindersRequest,
  ListRemindersResponse,
  AckReminderRequest,
  AckReminderResponse,
} from '../models/reminder';

export interface RemindersApi {
  getPreferences(patientId: string): Promise<ReminderPreferences>;
  updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences>;
  listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse>;
  ackReminder(req: AckReminderRequest): Promise<AckReminderResponse>;
}

