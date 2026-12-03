import { describe, it, expect } from 'vitest';
import { remindersMockApi } from './reminders.mock';

describe('Reminders Mock API (M7–M10)', () => {
  it('fetches and updates patient reminder preferences (M7 & M8)', async () => {
    const prefs = await remindersMockApi.getPreferences('pat_001');
    expect(prefs).toBeDefined();
    expect(prefs.patient_id).toBe('pat_001');
    expect(['text', 'visual', 'audio']).toContain(prefs.format);

    const updated = await remindersMockApi.updatePreferences({
      patient_id: 'pat_001',
      format: 'visual',
      times: ['08:00', '13:00', '20:00'],
      language: 'ar',
    });

    expect(updated.format).toBe('visual');
    expect(updated.language).toBe('ar');
    expect(updated.times).toEqual(['08:00', '13:00', '20:00']);
  });

  it('rejects preference updates with empty times (M8)', async () => {
    await expect(
      remindersMockApi.updatePreferences({
        patient_id: 'pat_001',
        format: 'text',
        times: [],
        language: 'en',
      })
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
    });
  });

  it('lists reminders with lock_screen_text privacy fields (M9)', async () => {
    const res = await remindersMockApi.listReminders({
      patient_id: 'pat_001',
      status: null,
      limit: 10,
    });

    expect(res.items.length).toBeGreaterThan(0);
    const first = res.items[0];
    expect(first).toBeDefined();
    if (!first) return;

    expect(first).toHaveProperty('lock_screen_text');
    expect(first).toHaveProperty('title');
    expect(first).toHaveProperty('body_text');
    expect(first).toHaveProperty('actions');
  });

  it('executes reminder actions: "taken" makes it acknowledged, like the service (M10)', async () => {
    const res = await remindersMockApi.listReminders({
      patient_id: 'pat_001',
      status: null,
      limit: 10,
    });

    const pendingItem = res.items.find((r) => r.status === 'pending') ?? res.items[0];
    expect(pendingItem).toBeDefined();
    if (!pendingItem) return;

    const actionRes = await remindersMockApi.ackReminder({
      patient_id: 'pat_001',
      reminder_id: pendingItem.reminder_id,
      action: 'taken',
    });

    expect(actionRes.status).toBe('acknowledged');

    // Executing action again on completed reminder throws REMINDER_ALREADY_HANDLED
    await expect(
      remindersMockApi.ackReminder({
        patient_id: 'pat_001',
        reminder_id: pendingItem.reminder_id,
        action: 'dismiss',
      })
    ).rejects.toMatchObject({
      code: 'REMINDER_ALREADY_HANDLED',
      status: 409,
    });
  });
});
