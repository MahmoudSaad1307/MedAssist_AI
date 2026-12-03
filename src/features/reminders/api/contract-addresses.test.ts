import { describe, it, expect, vi, afterEach } from 'vitest';
import { apiClient } from '@/core/api/api-client';
import { remindersHttpApi } from './reminders.http';
import { followupsHttpApi } from '@/features/followups/api/followups.http';

/**
 * M7–M13 at the contract's page addresses (api-contract.md, gateway table), as Mahmoud's gateway serves them. An id
 * in the address isn't sent again in the body: the gateway adds it.
 */
describe("Mazen's pages call the contract's addresses", () => {
  afterEach(() => vi.restoreAllMocks());

  it('reminder preferences, the list and answers (M7–M10)', async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    const put = vi.spyOn(apiClient, 'put').mockResolvedValue({});
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});

    await remindersHttpApi.getPreferences('pat_001');
    expect(get).toHaveBeenLastCalledWith('/api/patients/pat_001/preferences');

    await remindersHttpApi.updatePreferences({ patient_id: 'pat_001', format: 'audio', times: ['09:00'], language: 'ar' });
    expect(put).toHaveBeenCalledWith('/api/patients/pat_001/preferences', {
      format: 'audio',
      times: ['09:00'],
      language: 'ar',
    });

    await remindersHttpApi.listReminders({ patient_id: 'pat_001', limit: 50 });
    expect(get).toHaveBeenLastCalledWith('/api/reminders?patient_id=pat_001&limit=50');

    await remindersHttpApi.ackReminder({ reminder_id: 'rem_7', patient_id: 'pat_001', action: 'snooze', snooze_minutes: 15 });
    expect(post).toHaveBeenCalledWith('/api/reminders/rem_7/ack', {
      patient_id: 'pat_001',
      action: 'snooze',
      snooze_minutes: 15,
    });
  });

  it("follow-up check-ins and the doctor's list (M11–M13), with the doctor's id", async () => {
    const get = vi.spyOn(apiClient, 'get').mockResolvedValue({});
    const post = vi.spyOn(apiClient, 'post').mockResolvedValue({});

    await followupsHttpApi.getFollowup({ followup_id: 'fu_0005', patient_id: 'pat_001' });
    expect(get).toHaveBeenLastCalledWith('/api/followups/fu_0005?patient_id=pat_001');

    await followupsHttpApi.submitFollowup({
      followup_id: 'fu_0005',
      patient_id: 'pat_001',
      language: 'en',
      answers: [{ question_id: 'q1', input_method: 'choice', choice: 'better', text: null, audio_url: null }],
    });
    expect(post).toHaveBeenCalledWith('/api/followups/fu_0005/reply', {
      patient_id: 'pat_001',
      language: 'en',
      answers: [{ question_id: 'q1', input_method: 'choice', choice: 'better', text: null, audio_url: null }],
    });

    await followupsHttpApi.listDoctorFollowups({ doctor_id: 'doc_003', flagged_only: true, limit: 50 });
    expect(get).toHaveBeenLastCalledWith('/api/doctor/followups?doctor_id=doc_003&flagged_only=true&limit=50');
  });
});
