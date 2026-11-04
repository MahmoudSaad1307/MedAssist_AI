import type { ListRemindersRequest } from '../models/reminder';

export const reminderKeys = {
  all: ['reminders'] as const,
  preferences: (patientId: string) => [...reminderKeys.all, 'preferences', patientId] as const,
  lists: () => [...reminderKeys.all, 'list'] as const,
  list: (params: ListRemindersRequest) => [...reminderKeys.lists(), params] as const,
};

