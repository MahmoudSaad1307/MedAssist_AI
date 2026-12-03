import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { remindersApi } from './reminders.service';
import { reminderKeys } from './reminders.keys';
import type {
  UpdatePreferencesRequest,
  ListRemindersRequest,
  AckReminderRequest,
} from '../models/reminder';

export function useReminderPreferences(patientId: string, enabled = true) {
  return useQuery({
    queryKey: reminderKeys.preferences(patientId),
    queryFn: () => remindersApi.getPreferences(patientId),
    enabled: enabled && Boolean(patientId),
    staleTime: 1000 * 60 * 5,
  });
}

export function useUpdateReminderPreferences() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: UpdatePreferencesRequest) => remindersApi.updatePreferences(req),
    onSuccess: (data) => {
      queryClient.setQueryData(reminderKeys.preferences(data.patient_id), data);
      void queryClient.invalidateQueries({ queryKey: reminderKeys.lists() });
    },
  });
}

export function useReminders(params: ListRemindersRequest) {
  return useQuery({
    queryKey: reminderKeys.list(params),
    queryFn: () => remindersApi.listReminders(params),
    staleTime: 1000 * 30, // 30 seconds
    // Reminders are sent on the minute: check every 30 seconds, so a new one shows without reloading the page.
    refetchInterval: 1000 * 30,
  });
}

export function useAckReminder() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: AckReminderRequest) => remindersApi.ackReminder(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: reminderKeys.lists() });
    },
  });
}

