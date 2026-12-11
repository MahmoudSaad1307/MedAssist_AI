import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import ReviewQueuePage from './ReviewQueuePage';
import { educationApi } from '../api/education.service';

vi.mock('@/core/auth/auth.store', () => ({
  useAuthStore: () => ({
    user: { user_id: 'usr_doc_003', role: 'doctor', doctor_id: 'doc_003' },
  }),
}));

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <ReviewQueuePage />
      </MemoryRouter>
    </QueryClientProvider>
  );
}

describe('ReviewQueuePage', () => {
  beforeEach(async () => {
    vi.restoreAllMocks();
    await i18n.changeLanguage('en');
  });

  it('renders pending review items immediately once loaded and preserves text when toggling Edit', async () => {
    vi.spyOn(educationApi, 'listPendingReview').mockResolvedValue({
      total: 1,
      items: [
        {
          content_id: 'edu_0015',
          topic: 'gestational diabetes',
          language: 'en',
          title: 'Understanding Gestational Diabetes',
          text: 'Gestational diabetes affects blood sugar during pregnancy. Ask your doctor.',
          caption: 'Blood sugar monitoring during pregnancy',
          alt_text: 'Blood sugar monitoring diagram',
          audio_transcript: 'Gestational diabetes affects blood sugar during pregnancy.',
          safety_flags: [],
          source_passages: [
            {
              chunk_id: 'chunk_0001',
              text: 'Screening is recommended at 24 to 28 weeks.',
              source: {
                document_id: 'kdoc_0001',
                title: 'WHO Diabetes Report',
                organization: 'WHO',
                year: 2016,
                page: 12,
                topic: 'diabetes',
              },
            },
          ],
          created_at: '2026-12-11T22:00:00Z',
        },
      ],
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getAllByText('Understanding Gestational Diabetes').length).toBeGreaterThan(0);
    });

    expect(
      screen.getByText('Gestational diabetes affects blood sugar during pregnancy. Ask your doctor.')
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(
      screen.getByLabelText('Edit explanation text')
    ).toHaveValue('Gestational diabetes affects blood sugar during pregnancy. Ask your doctor.');
  });
});
