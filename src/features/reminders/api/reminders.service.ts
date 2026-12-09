import type { RemindersApi } from './reminders.api';
import type {
  ReminderPreferences,
  UpdatePreferencesRequest,
  ListRemindersRequest,
  ListRemindersResponse,
  AckReminderRequest,
  AckReminderResponse,
} from '../models/reminder';
import { remindersHttpApi } from './reminders.http';
import { executeApiCall } from '@/core/api/mock-runner';

class RemindersService implements RemindersApi {
  private run<T>(endpointId: string, mock: (api: RemindersApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    if (!__MOCKS_ENABLED__) {
      return http();
    }
    return executeApiCall(endpointId, async () => {
      const { remindersMockApi } = await import('./reminders.mock');
      return mock(remindersMockApi);
    }, http);
  }

  async getPreferences(patientId: string): Promise<ReminderPreferences> {
    return this.run('M7', (api) => api.getPreferences(patientId), () => remindersHttpApi.getPreferences(patientId));
  }

  async updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences> {
    return this.run('M8', (api) => api.updatePreferences(req), () => remindersHttpApi.updatePreferences(req));
  }

  async listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse> {
    return this.run('M9', (api) => api.listReminders(req), () => remindersHttpApi.listReminders(req));
  }

  async ackReminder(req: AckReminderRequest): Promise<AckReminderResponse> {
    return this.run('M10', (api) => api.ackReminder(req), () => remindersHttpApi.ackReminder(req));
  }
}

export const remindersApi = new RemindersService();
