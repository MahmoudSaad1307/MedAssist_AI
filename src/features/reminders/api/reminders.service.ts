import type { RemindersApi } from './reminders.api';
import type {
  ReminderPreferences,
  UpdatePreferencesRequest,
  ListRemindersRequest,
  ListRemindersResponse,
  AckReminderRequest,
  AckReminderResponse,
} from '../models/reminder';
import { remindersMockApi } from './reminders.mock';
import { remindersHttpApi } from './reminders.http';
import { executeApiCall } from '@/core/api/mock-runner';

class RemindersService implements RemindersApi {
  async getPreferences(patientId: string): Promise<ReminderPreferences> {
    return executeApiCall('M7', () => remindersMockApi.getPreferences(patientId), () =>
      remindersHttpApi.getPreferences(patientId)
    );
  }

  async updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences> {
    return executeApiCall('M8', () => remindersMockApi.updatePreferences(req), () =>
      remindersHttpApi.updatePreferences(req)
    );
  }

  async listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse> {
    return executeApiCall('M9', () => remindersMockApi.listReminders(req), () =>
      remindersHttpApi.listReminders(req)
    );
  }

  async ackReminder(req: AckReminderRequest): Promise<AckReminderResponse> {
    return executeApiCall('M10', () => remindersMockApi.ackReminder(req), () =>
      remindersHttpApi.ackReminder(req)
    );
  }
}

export const remindersApi = new RemindersService();

