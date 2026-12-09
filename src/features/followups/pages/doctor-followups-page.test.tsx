import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { useAuthStore, type AuthUser } from '@/core/auth/auth.store';
import { ToastContext } from '@/shared/ui/use-toast';
import DoctorFollowupsPage from './DoctorFollowupsPage';
import { followupsApi } from '../api/followups.service';
import type { DoctorFollowupItem } from '../models/followup';

const DOCTOR: AuthUser = {
  user_id: 'usr_doc_007',
  email: 'doctor@example.local',
  full_name: 'Test Doctor',
  role: 'doctor',
  patient_id: null,
  doctor_id: 'doc_007',
  preferred_language: 'en',
};

function checkin(id: string, overrides: Partial<DoctorFollowupItem> = {}): DoctorFollowupItem {
  return {
    followup_id: id,
    patient_id: 'pat_001',
    patient_name: 'Demo Patient One',
    answered_at: '2026-12-03T10:00:00+02:00',
    trend: 'same',
    flagged: false,
    flag_reason: null,
    ai_summary: 'Patient says the pain is the same.',
    approval_status: 'draft',
    ...overrides,
  };
}

const FLAGGED = checkin('fu_0001', {
  flagged: true,
  trend: 'worsening',
  flag_reason: 'Patient mentions: chest pain',
  ai_summary: 'Patient reports chest pain at night.',
});
// Answered while the AI was down: the summary comes later.
const NO_SUMMARY = checkin('fu_0002', { patient_name: 'Demo Patient Two', ai_summary: null });

const toast = { success: vi.fn(), error: vi.fn(), warning: vi.fn(), info: vi.fn() };

function renderPage() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ToastContext.Provider value={{ toast }}>
        <MemoryRouter>
          <DoctorFollowupsPage />
        </MemoryRouter>
      </ToastContext.Provider>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  usePreferencesStore.getState().setLanguage('en');
  useAuthStore.setState({ user: DOCTOR });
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
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  useAuthStore.setState({ user: null });
});

describe('Doctor follow-ups page', () => {
  it("lists the logged-in doctor's answered check-ins, with the waiting and expired ones on their own tabs", async () => {
    const list = vi.spyOn(followupsApi, 'listDoctorFollowups').mockImplementation(async (req) => ({
      items: req.status === 'answered' ? [FLAGGED] : [checkin('fu_0009', { answered_at: null, ai_summary: null })],
      total: 1,
    }));
    renderPage();

    expect(await screen.findByText('Patient reports chest pain at night.', { exact: false })).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith({ doctor_id: 'doc_007', status: 'answered', flagged_only: false, limit: 50 });

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Waiting for answer' }));
    expect(await screen.findByText('Not answered yet')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({ doctor_id: 'doc_007', status: 'pending', flagged_only: false, limit: 50 });
    // Only answered check-ins can be flagged, and there is nothing to approve yet.
    expect(screen.queryByRole('button', { name: /Flagged Only/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();

    fireEvent.mouseDown(screen.getByRole('tab', { name: 'Expired' }));
    expect(await screen.findByText('Expired without an answer')).toBeInTheDocument();
    expect(list).toHaveBeenLastCalledWith({ doctor_id: 'doc_007', status: 'expired', flagged_only: false, limit: 50 });
  });

  it("table: approves as the logged-in doctor, only check-ins with a summary, and shows the flag's reason", async () => {
    vi.spyOn(followupsApi, 'listDoctorFollowups').mockResolvedValue({ items: [FLAGGED, NO_SUMMARY], total: 2 });
    const approve = vi.spyOn(followupsApi, 'approveFollowup').mockResolvedValue({
      entity_type: 'followup_summary',
      entity_id: 'fu_0001',
      review_status: 'approved',
      reviewed_by: 'doc_007',
      reviewed_at: '2026-12-03T11:00:00+02:00',
    });
    renderPage();

    const tableButton = await screen.findByRole('button', { name: 'Table View' });
    fireEvent.click(tableButton);
    expect(tableButton).toHaveAttribute('aria-pressed', 'true');

    const table = await screen.findByRole('table');
    const [, flaggedRow, waitingRow] = within(table).getAllByRole('row');
    expect(within(flaggedRow!).getByText('Patient mentions: chest pain')).toBeInTheDocument();
    expect(within(flaggedRow!).getByText('AI draft, needs your review')).toBeInTheDocument();
    expect(within(waitingRow!).getByText(/The summary of the answers is being prepared/)).toBeInTheDocument();
    expect(within(waitingRow!).queryByRole('button', { name: /Approve/ })).not.toBeInTheDocument();

    fireEvent.click(within(flaggedRow!).getByRole('button', { name: /Approve/ }));
    await waitFor(() =>
      expect(approve).toHaveBeenCalledWith({
        entity_type: 'followup_summary',
        entity_id: 'fu_0001',
        decision: 'approve',
        reviewer_id: 'doc_007',
      })
    );
  });

  it('Arabic: the page speaks Arabic, and an English summary keeps reading left to right', async () => {
    await i18n.changeLanguage('ar');
    usePreferencesStore.getState().setLanguage('ar');
    vi.spyOn(followupsApi, 'listDoctorFollowups').mockResolvedValue({ items: [FLAGGED, NO_SUMMARY], total: 2 });
    renderPage();

    expect(await screen.findByRole('heading', { name: 'فرز المتابعات', level: 1 })).toBeInTheDocument();
    const summary = await screen.findByText('Patient reports chest pain at night.', { exact: false });
    expect(summary).toHaveAttribute('dir', 'auto');
    expect(screen.getByText('مسودة، تحتاج مراجعتك')).toBeInTheDocument();
    expect(screen.getByText(/يجري إعداد ملخص الإجابات/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'عرض الجدول' }));
    const table = await screen.findByRole('table');
    expect(within(table).queryByText(/draft/i)).not.toBeInTheDocument();
    // Both answer times, with the month in Arabic.
    expect(within(table).getAllByText(/ديسمبر/)).toHaveLength(2);
  });
});
