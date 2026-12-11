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
          image: {
            url: 'https://proj.supabase.co/storage/v1/object/public/medassist-files/knowledge/images/edu_0015.svg',
            alt_text: 'Blood sugar monitoring diagram',
          },
          audio_url: 'https://proj.supabase.co/storage/v1/object/public/medassist-files/knowledge/audio/edu_0015.wav',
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

    const img = screen.getByRole('img', { name: 'Blood sugar monitoring diagram' });
    expect(img).toHaveAttribute(
      'src',
      'https://proj.supabase.co/storage/v1/object/public/medassist-files/knowledge/images/edu_0015.svg'
    );
    expect(screen.getByRole('region', { name: /Audio player: Understanding Gestational Diabetes/i })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /edit/i }));
    expect(
      screen.getByLabelText('Edit explanation text')
    ).toHaveValue('Gestational diabetes affects blood sugar during pregnancy. Ask your doctor.');
  });

  it('shows exact media diagnostics and lets doctor retry generating missing media', async () => {
    vi.spyOn(educationApi, 'listPendingReview').mockResolvedValue({
      total: 1,
      items: [
        {
          content_id: 'edu_0016',
          topic: 'hypertension',
          language: 'en',
          title: 'Understanding Hypertension',
          text: 'Monitor blood pressure regularly. Ask your doctor.',
          caption: null,
          alt_text: null,
          audio_transcript: 'Monitor blood pressure regularly.',
          image: null,
          audio_url: null,
          audio_status: 'failed',
          media_error: 'audio_unavailable: Speech synthesis failed: Gemini TTS (429 quota exceeded)',
          safety_flags: [],
          source_passages: [],
          created_at: '2026-12-11T22:00:00Z',
        },
      ],
    });

    const regenSpy = vi.spyOn(educationApi, 'regenerateMedia').mockResolvedValue({
      content_id: 'edu_0016',
      image_url: 'https://proj.supabase.co/storage/v1/object/public/medassist-files/knowledge/images/edu_0016.svg',
      audio_url: null,
      warnings: ['audio_unavailable: Speech synthesis failed: still rate limited'],
    });

    renderPage();

    await waitFor(() => {
      expect(screen.getByText(/Gemini TTS \(429 quota exceeded\)/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Generate Media/i }));

    await waitFor(() => {
      expect(regenSpy).toHaveBeenCalledWith('edu_0016');
      expect(screen.getByText(/still rate limited/)).toBeInTheDocument();
    });
  });
});
