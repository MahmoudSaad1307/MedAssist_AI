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

/** The contract's page addresses (api-contract.md, gateway table), the same as Mahmoud's gateway. */
export class RemindersHttpApi implements RemindersApi {
  /** M7: GET /api/patients/:id/preferences */
  async getPreferences(patientId: string): Promise<ReminderPreferences> {
    return apiClient.get<ReminderPreferences>(`/api/patients/${encodeURIComponent(patientId)}/preferences`);
  }

  /** M8: PUT /api/patients/:id/preferences (the patient's id is in the address) */
  async updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences> {
    const { patient_id, ...preferences } = req;
    return apiClient.put<ReminderPreferences>(
      `/api/patients/${encodeURIComponent(patient_id)}/preferences`,
      preferences
    );
  }

  /** M9: GET /api/reminders */
  async listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse> {
    const params = new URLSearchParams({ patient_id: req.patient_id });
    if (req.status) params.set('status', req.status);
    if (req.limit) params.set('limit', String(req.limit));

    return apiClient.get<ListRemindersResponse>(`/api/reminders?${params.toString()}`);
  }

  /** M10: POST /api/reminders/:id/ack (the reminder's id is in the address) */
  async ackReminder(req: AckReminderRequest): Promise<AckReminderResponse> {
    const { reminder_id, ...answer } = req;
    return apiClient.post<AckReminderResponse>(`/api/reminders/${encodeURIComponent(reminder_id)}/ack`, answer);
  }
}

export const remindersHttpApi = new RemindersHttpApi();
