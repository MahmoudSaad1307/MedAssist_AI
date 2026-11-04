import type { RemindersApi } from './reminders.api';
import type {
  ReminderPreferences,
  UpdatePreferencesRequest,
  ListRemindersRequest,
  ListRemindersResponse,
  AckReminderRequest,
  AckReminderResponse,
} from '../models/reminder';
import { apiClient } from '@/core/api/api-client';

export class RemindersHttpApi implements RemindersApi {
  async getPreferences(patientId: string): Promise<ReminderPreferences> {
    return apiClient.get<ReminderPreferences>(
      `/api/reminders/preferences?patient_id=${encodeURIComponent(patientId)}`
    );
  }

  async updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences> {
    return apiClient.put<ReminderPreferences>('/api/reminders/preferences', req);
  }

  async listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse> {
    const params = new URLSearchParams({ patient_id: req.patient_id });
    if (req.status) params.set('status', req.status);
    if (req.limit) params.set('limit', String(req.limit));

    return apiClient.get<ListRemindersResponse>(`/api/reminders?${params.toString()}`);
  }

  async ackReminder(req: AckReminderRequest): Promise<AckReminderResponse> {
    return apiClient.post<AckReminderResponse>('/api/reminders/ack', req);
  }
}

export const remindersHttpApi = new RemindersHttpApi();

