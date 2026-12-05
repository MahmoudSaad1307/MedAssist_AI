import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, within, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { ToastContext } from '@/shared/ui/use-toast';
import FollowupCheckinPage from './FollowupCheckinPage';
import { followupsApi } from '../api/followups.service';
import { remindersApi } from '@/features/reminders/api/reminders.service';
import { ApiError } from '@/core/api/api-error';
import type { FollowupCheckin } from '../models/followup';
import type { ReminderItem } from '@/features/reminders/models/reminder';

function checkin(id: string, status: FollowupCheckin['status']): FollowupCheckin {
  return {
    followup_id: id,
    visit_id: 'visit_0040',
    status,
    questions: [
      {
        question_id: 'q1',
        text: 'How are you feeling compared to your last visit?',
        type: 'choice',
        choices: [
          { value: 'better', label: 'Better' },
          { value: 'same', label: 'The same' },
          { value: 'worse', label: 'Worse' },
        ],
      },
      { question_id: 'q2', text: 'Is there anything else you want your doctor to know?', type: 'free' },
    ],
    expires_at: '2026-12-11T23:59:00+02:00',
  };
}

/** A check-in's reminder, as M9 lists it (contract 0.3: source_id is the check-in). */
function checkinReminder(id: string, followupId: string, scheduledAt: string, text: string): ReminderItem {
  return {
    reminder_id: id,
    type: 'followup',
    source_id: followupId,
    format: 'text',
    scheduled_at: scheduledAt,
    status: 'sent',
    lock_screen_text: 'You have a reminder in MedAssist',
    title: 'How are you feeling?',
    body_text: text,
    icon: 'clipboard',
    audio: null,
    actions: ['dismiss'],
  };
}

const TAREK = checkinReminder(
  'rem_0110',
  'fu_0024',
  '2026-12-03T16:01:00+02:00',
  'Dr. Tarek Mansour would like a short check-in after your visit on 2026-12-03.'
);
const SARAH = checkinReminder(
  'rem_0111',
  'fu_0025',
  '2026-12-03T16:02:00+02:00',
  'Dr. Sarah El-Masry would like a short check-in after your visit on 2026-12-03.'
);
const ANSWERED = checkinReminder('rem_0090', 'fu_0022', '2026-12-02T10:31:00+02:00', 'An answered one.');

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

function renderAt(address: string) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastContext.Provider value={{ toast }}>
        <MemoryRouter initialEntries={[address]}>
          <FollowupCheckinPage />
        </MemoryRouter>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}

/** M11 for each check-in: fu_0022 is answered, fu_0020 expired, the others wait for an answer. */
function checkinsAre() {
  return vi.spyOn(followupsApi, 'getFollowup').mockImplementation(async ({ followup_id }) => {
    if (followup_id === 'fu_0020') throw new ApiError(409, 'FOLLOWUP_EXPIRED', 'Follow-up has expired');
    return checkin(followup_id, followup_id === 'fu_0022' ? 'answered' : 'pending');
  });
}

beforeEach(async () => {
  vi.clearAllMocks();
  await i18n.changeLanguage('en');
  usePreferencesStore.getState().setLanguage('en');
  // jsdom has none. The fade-in wrapper (ScrollAnimation) needs it: report every block as on screen.
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(private readonly callback: IntersectionObserverCallback) {}
      observe(target: Element) {
        this.callback(
          [{ isIntersecting: true, target } as IntersectionObserverEntry],
          this as unknown as IntersectionObserver
        );
      }
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    }
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Follow-ups page (patient)', () => {
  it("opened from a check-in's link, it shows that check-in's questions", async () => {
    checkinsAre();
    renderAt('/followups?followup_id=fu_0024');
    expect(await screen.findByText('How are you feeling compared to your last visit?')).toBeInTheDocument();
  });

  it('without a link it lists the check-ins waiting for an answer, found through their reminders', async () => {
    const list = vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({
      items: [
        SARAH,
        // A second reminder for the same check-in: still listed once, with the first reminder's text.
        { ...TAREK, reminder_id: 'rem_0120', scheduled_at: '2026-12-06T16:01:00+02:00', body_text: 'Still open.' },
        TAREK,
        ANSWERED,
        checkinReminder('rem_0080', 'fu_0020', '2026-11-20T10:00:00+02:00', 'An expired one.'),
      ],
      total: 5,
    });
    const get = checkinsAre();
    renderAt('/followups');

    const waiting = await screen.findByRole('region', { name: 'Check-ins waiting for your answer' });
    const items = within(waiting).getAllByRole('listitem');
    // Newest first: Dr. Sarah's check-in started a minute later.
    expect(items.map((item) => item.querySelector('p')?.textContent)).toEqual([SARAH.body_text, TAREK.body_text]);
    expect(within(items[1]!).getByText('Please answer it by Fri 11 Dec.')).toBeInTheDocument();
    expect(within(items[1]!).getByRole('link', { name: 'Answer now' })).toHaveAttribute(
      'href',
      '/followups?followup_id=fu_0024'
    );
    expect(screen.queryByText('An answered one.')).not.toBeInTheDocument();
    expect(screen.queryByText('An expired one.')).not.toBeInTheDocument();
    expect(screen.queryByText(/already answered/)).not.toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ patient_id: 'pat_001', limit: 50 });
    expect(get).toHaveBeenCalledTimes(4); // each check-in once
  });

  it('nothing waiting: says the last check-in was answered', async () => {
    vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({ items: [ANSWERED], total: 1 });
    checkinsAre();
    renderAt('/followups');

    expect(
      await screen.findByText('You have answered your last check-in. Your doctor will review it.')
    ).toBeInTheDocument();
  });

  it('no check-ins at all: says nothing is waiting, without opening a demo check-in', async () => {
    vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({ items: [], total: 0 });
    const get = checkinsAre();
    renderAt('/followups');

    expect(await screen.findByText('No check-in is waiting for your answer.')).toBeInTheDocument();
    expect(screen.getByText(/It shows here and in your reminders/)).toBeInTheDocument();
    expect(get).not.toHaveBeenCalled();
  });
});

/** Answers both questions of fu_0024 and presses Submit. */
async function answerAndSubmit() {
  fireEvent.click(await screen.findByRole('button', { name: /Better/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Next Question' }));
  fireEvent.change(await screen.findByRole('textbox'), { target: { value: 'Still a little tired' } });
  fireEvent.click(screen.getByRole('button', { name: /Submit Update/ }));
}

describe('Sending the answers while the AI is down', () => {
  it('answers saved despite an AI error (503) get the thank-you, not "Submission Failed"', async () => {
    let saved = false;
    vi.spyOn(followupsApi, 'getFollowup').mockImplementation(async ({ followup_id }) =>
      checkin(followup_id, saved ? 'answered' : 'pending')
    );
    vi.spyOn(followupsApi, 'submitFollowup').mockImplementation(async () => {
      saved = true; // the service keeps the answers and the flag, then reports the AI
      throw new ApiError(503, 'AI_UNAVAILABLE', 'AI service is unavailable');
    });
    renderAt('/followups?followup_id=fu_0024');

    await answerAndSubmit();

    expect(await screen.findByText('Thank you. Your doctor will review your answers.')).toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith('Check-in Complete', expect.any(String));
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('an AI error with nothing saved still says the sending failed', async () => {
    vi.spyOn(followupsApi, 'getFollowup').mockResolvedValue(checkin('fu_0024', 'pending'));
    vi.spyOn(followupsApi, 'submitFollowup').mockRejectedValue(
      new ApiError(502, 'AI_INVALID_OUTPUT', 'AI answer was not valid')
    );
    renderAt('/followups?followup_id=fu_0024');

    await answerAndSubmit();

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Submission Failed', expect.any(String)));
    expect(screen.queryByText('Thank you. Your doctor will review your answers.')).not.toBeInTheDocument();
  });
});
