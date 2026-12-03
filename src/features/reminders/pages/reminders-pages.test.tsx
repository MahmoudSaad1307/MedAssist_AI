import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { useDevStore } from '@/dev/dev-store';
import { ToastContext } from '@/shared/ui/use-toast';
import RemindersCenterPage from './RemindersCenterPage';
import ReminderPreferencesPage from './ReminderPreferencesPage';
import { remindersApi } from '../api/reminders.service';
import { reminderKeys } from '../api/reminders.keys';
import type { ReminderItem, ReminderPreferences, ReminderStatus } from '../models/reminder';

const PREFERENCES: ReminderPreferences = {
  patient_id: 'pat_001',
  format: 'visual',
  times: ['08:00', '20:00'],
  language: 'en',
  updated_at: '2026-12-03T03:14:55+02:00',
};

function reminder(id: string, title: string, status: ReminderStatus, actions: ReminderItem['actions']): ReminderItem {
  return {
    reminder_id: id,
    type: 'appointment',
    title,
    body_text: `${title} details`,
    icon: 'calendar',
    format: 'text',
    audio: null,
    lock_screen_text: 'You have a reminder in MedAssist',
    scheduled_at: '2026-12-03T12:00:00+02:00',
    status,
    actions,
  };
}

// M9 lists the newest first.
const REMINDERS: ReminderItem[] = [
  reminder('rem_4', 'Not sent yet', 'pending', ['confirm', 'dismiss']),
  reminder('rem_3', 'Waiting for you', 'sent', ['confirm', 'dismiss']),
  reminder('rem_2', 'Snoozed one', 'snoozed', ['confirm', 'dismiss']),
  reminder('rem_1', 'Answered one', 'acknowledged', []),
];

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

function renderPage(page: React.ReactElement, client = new QueryClient()) {
  render(
    <QueryClientProvider client={client}>
      <ToastContext.Provider value={{ toast }}>
        <MemoryRouter>{page}</MemoryRouter>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
  return client;
}

const shownTitles = () =>
  ['Not sent yet', 'Waiting for you', 'Snoozed one', 'Answered one'].filter((title) =>
    screen.queryByText(title)
  );

beforeEach(async () => {
  await i18n.changeLanguage('en');
  useDevStore.getState().setLanguage('en');
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    }
  );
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

describe('Reminders Center', () => {
  it('sorts reminders into tabs by the contract statuses, so answered ones are in History', async () => {
    const list = vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({ items: REMINDERS, total: 4 });
    vi.spyOn(remindersApi, 'getPreferences').mockResolvedValue(PREFERENCES);
    renderPage(<RemindersCenterPage />);

    expect(await screen.findByRole('tab', { name: 'All (4)' })).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ patient_id: 'pat_001', limit: 50 });
    expect(shownTitles()).toEqual(['Not sent yet', 'Waiting for you', 'Snoozed one', 'Answered one']);

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Active' }));
    await waitFor(() => expect(shownTitles()).toEqual(['Waiting for you', 'Snoozed one']));

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'History' }));
    await waitFor(() => expect(shownTitles()).toEqual(['Answered one']));

    // Not sent yet: listed under Upcoming, without buttons to answer it.
    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Upcoming' }));
    await waitFor(() => expect(shownTitles()).toEqual(['Not sent yet']));
    expect(screen.queryByRole('button', { name: 'Confirm' })).not.toBeInTheDocument();
  });

  it('shows the reminder settings in use, and that existing reminders keep theirs', async () => {
    vi.spyOn(remindersApi, 'listReminders').mockResolvedValue({ items: REMINDERS, total: 4 });
    vi.spyOn(remindersApi, 'getPreferences').mockResolvedValue(PREFERENCES);
    renderPage(<RemindersCenterPage />);

    const settings = await screen.findByRole('region', { name: 'Your reminder settings' });
    // The times sit in their own left-to-right span, so the whole line is read from the paragraph.
    expect(
      within(settings).getByText(
        (_, element) => element?.tagName === 'P' && element.textContent === 'Visual card · 08:00 · 20:00 · English'
      )
    ).toBeInTheDocument();
    expect(within(settings).getByText(/Reminders you already have keep the format and language/)).toBeInTheDocument();
  });
});

describe('Reminder Preferences', () => {
  it('links back to the reminders, and a background refresh keeps choices not saved yet', async () => {
    vi.spyOn(remindersApi, 'getPreferences').mockResolvedValue(PREFERENCES);
    const client = renderPage(<ReminderPreferencesPage />);

    expect(screen.getByRole('link', { name: 'Back to reminders' })).toHaveAttribute('href', '/reminders');
    const visual = await screen.findByRole('button', { name: /Visual Card/ });
    await waitFor(() => expect(visual).toHaveAttribute('aria-pressed', 'true'));

    fireEvent.click(screen.getByRole('button', { name: /Audio Voice/ }));
    // The saved preferences come again (as when coming back to the browser tab after a while).
    client.setQueryData(reminderKeys.preferences('pat_001'), { ...PREFERENCES, updated_at: '2026-12-03T04:00:00+02:00' });

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Audio Voice/ })).toHaveAttribute('aria-pressed', 'true')
    );
    expect(screen.getByRole('button', { name: /Visual Card/ })).toHaveAttribute('aria-pressed', 'false');
  });
});
