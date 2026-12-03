import type { RemindersApi } from './reminders.api';
import type {
  ReminderPreferences,
  UpdatePreferencesRequest,
  ListRemindersRequest,
  ListRemindersResponse,
  AckReminderRequest,
  AckReminderResponse,
  ReminderItem,
} from '../models/reminder';
import {
  INITIAL_REMINDER_PREFERENCES,
  INITIAL_REMINDERS,
} from '../mocks/reminders.data';
import { ApiError } from '@/core/api/api-error';

class RemindersMockApi implements RemindersApi {
  private preferences: Map<string, ReminderPreferences> = new Map(
    Object.entries(INITIAL_REMINDER_PREFERENCES)
  );

  private reminders: ReminderItem[] = [...INITIAL_REMINDERS];

  async getPreferences(patientId: string): Promise<ReminderPreferences> {
    const existing = this.preferences.get(patientId);
    if (existing) {
      return { ...existing };
    }

    // Default preferences per M7 contract
    return {
      patient_id: patientId,
      format: 'text',
      times: ['09:00'],
      language: 'ar',
      updated_at: null,
    };
  }

  async updatePreferences(req: UpdatePreferencesRequest): Promise<ReminderPreferences> {
    if (!req.patient_id) {
      throw new ApiError(
        404,
        'PATIENT_NOT_FOUND',
        `Patient ${req.patient_id} was not found in the system.`
      );
    }

    if (!req.times || req.times.length === 0 || req.times.length > 6) {
      throw new ApiError(
        400,
        'INVALID_INPUT',
        'Preferences require between 1 and 6 scheduled times.'
      );
    }

    const updated: ReminderPreferences = {
      ...req,
      updated_at: new Date().toISOString(),
    };

    this.preferences.set(req.patient_id, updated);
    return { ...updated };
  }

  async listReminders(req: ListRemindersRequest): Promise<ListRemindersResponse> {
    let filtered = [...this.reminders];

    if (req.status) {
      filtered = filtered.filter((r) => r.status === req.status);
    }

    if (req.limit && req.limit > 0) {
      filtered = filtered.slice(0, req.limit);
    }

    return {
      items: filtered,
      total: filtered.length,
    };
  }

  async ackReminder(req: AckReminderRequest): Promise<AckReminderResponse> {
    const reminderIndex = this.reminders.findIndex((r) => r.reminder_id === req.reminder_id);

    if (reminderIndex === -1) {
      throw new ApiError(
        404,
        'REMINDER_NOT_FOUND',
        `Reminder ${req.reminder_id} not found.`
      );
    }

    const current = this.reminders[reminderIndex]!;

    // Like the service (contract M10): only an acknowledged or dismissed reminder is already handled.
    if (current.status === 'acknowledged' || current.status === 'dismissed') {
      throw new ApiError(
        409,
        'REMINDER_ALREADY_HANDLED',
        `Reminder ${req.reminder_id} has already been answered (${current.status}).`
      );
    }

    let nextStatus: ReminderItem['status'] = 'acknowledged';
    let snoozedUntil: string | null = null;

    if (req.action === 'taken') {
      nextStatus = 'acknowledged';
    } else if (req.action === 'snooze') {
      nextStatus = 'snoozed';
      const mins = req.snooze_minutes || 15;
      const snoozeDate = new Date(Date.now() + mins * 60 * 1000);
      snoozedUntil = snoozeDate.toISOString();
    } else if (req.action === 'dismiss') {
      nextStatus = 'dismissed';
    } else if (req.action === 'confirm') {
      nextStatus = 'acknowledged';
    }

    const updated: ReminderItem = {
      ...current,
      status: nextStatus,
      actions: [], // Once handled, actions are cleared
    };

    this.reminders[reminderIndex] = updated;

    return {
      reminder_id: req.reminder_id,
      status: nextStatus,
      snoozed_until: snoozedUntil,
    };
  }
}

export const remindersMockApi = new RemindersMockApi();
