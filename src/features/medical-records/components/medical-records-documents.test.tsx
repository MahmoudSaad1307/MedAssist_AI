import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { UploadPanel } from './UploadPanel';
import { validateMedicalDocument } from '../models/medical-document-validation';
import { medicalRecordsApi } from '../api/medical-records.service';
import type { MedicalDocument } from '../models/medical-records';

function renderFeature(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('medical document upload validation', () => {
  it('rejects a misleading extension and MIME combination', () => {
    expect(validateMedicalDocument(new File(['content'], 'report.pdf', { type: 'image/png' }))).toBe('mime');
  });

  it('rejects an empty file', () => {
    expect(validateMedicalDocument(new File([], 'empty.pdf', { type: 'application/pdf' }))).toBe('empty');
  });

  it('rejects a file larger than 15 MB', () => {
    expect(validateMedicalDocument(new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' }))).toBe('size');
  });

  it('announces validation errors and resets rejected input', async () => {
    const user = userEvent.setup();
    const { container } = renderFeature(<UploadPanel />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['bad'], 'wrong.pdf', { type: 'image/png' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/does not match/i);
    expect(screen.getByRole('status')).toHaveTextContent(/does not match/i);
    expect(input.value).toBe('');
  });

  it('announces upload progress and cancellation accessibly', async () => {
    const user = userEvent.setup();
    vi.spyOn(medicalRecordsApi, 'uploadDocument').mockImplementation((input) => new Promise((_resolve, reject) => {
      input.on_progress?.(35);
      input.signal?.addEventListener('abort', () => reject(new DOMException('Cancelled', 'AbortError')));
    }));
    const { container } = renderFeature(<UploadPanel />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['pdf'], 'progress.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'Upload document' }));
    expect(await screen.findByRole('progressbar')).toHaveAttribute('aria-valuenow', '35');
    expect(screen.getByText('35%')).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent('Upload progress: 35 percent.');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Cancel upload' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Cancel upload' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Upload cancelled');
    // The file stays selected after a cancel, so focus returns to the (re-enabled) submit button.
    await waitFor(() => expect(screen.getByRole('button', { name: 'Upload document' })).toHaveFocus());
  });

  it('offers retry after a failed upload and completes on retry', async () => {
    const user = userEvent.setup();
    const uploaded: MedicalDocument = {
      document_id: 'mdoc_test_retry', patient_id: 'patient_demo_001', file_name: 'retry.pdf', size_bytes: 3,
      category: 'laboratory', status: 'uploaded', uploaded_at: '2026-11-19T00:00:00+02:00', page_count: null, error_message: null,
    };
    vi.spyOn(medicalRecordsApi, 'uploadDocument')
      .mockRejectedValueOnce(new Error('safe test failure'))
      .mockResolvedValueOnce(uploaded);
    const { container } = renderFeature(<UploadPanel />);
    const input = container.querySelector('input[type="file"]') as HTMLInputElement;
    await user.upload(input, new File(['pdf'], 'retry.pdf', { type: 'application/pdf' }));
    await user.click(screen.getByRole('button', { name: 'Upload document' }));
    await user.click(await screen.findByRole('button', { name: 'Retry upload' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Upload complete');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Choose file' })).toHaveFocus());
  });
});
