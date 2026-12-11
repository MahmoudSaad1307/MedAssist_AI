import React from 'react';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { EditDocumentDialog } from './EditDocumentDialog';
import { knowledgeApi } from '../api/knowledge.service';
import type { KnowledgeDocument } from '../models/knowledge';

const toastSuccess = vi.fn();
const toastError = vi.fn();

vi.mock('@/shared/ui/use-toast', () => ({
  useToast: () => ({
    toast: {
      success: toastSuccess,
      error: toastError,
      info: vi.fn(),
    },
  }),
}));

vi.mock('@/core/preferences/preferences.store', () => ({
  usePreferencesStore: () => ({ language: 'en' }),
}));

const sampleDoc: KnowledgeDocument = {
  document_id: 'kdoc_0001',
  title: 'Who global report on diabetes 2016',
  organization: 'Who',
  year: 2016,
  topic: 'diabetes',
  language: 'en',
  status: 'stored',
  chunk_count: 42,
  error_message: null,
  uploaded_at: '2026-12-11T20:00:00Z',
};

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
}

describe('EditDocumentDialog', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    toastSuccess.mockClear();
    toastError.mockClear();
  });

  it('pre-fills document metadata and submits updated values', async () => {
    const updateSpy = vi.spyOn(knowledgeApi, 'updateDocument').mockResolvedValue({
      ...sampleDoc,
      title: 'WHO Global Report on Diabetes',
      organization: 'WHO',
    });
    const onClose = vi.fn();

    renderWithQuery(<EditDocumentDialog document={sampleDoc} isOpen={true} onClose={onClose} />);

    const titleInput = screen.getByDisplayValue('Who global report on diabetes 2016');
    const orgInput = screen.getByDisplayValue('Who');
    const yearInput = screen.getByDisplayValue('2016');
    const topicInput = screen.getByDisplayValue('diabetes');

    fireEvent.change(titleInput, { target: { value: 'WHO Global Report on Diabetes' } });
    fireEvent.change(orgInput, { target: { value: 'WHO' } });
    fireEvent.change(yearInput, { target: { value: '2020' } });
    fireEvent.change(topicInput, { target: { value: 'diabetes mellitus' } });

    fireEvent.click(screen.getByRole('button', { name: 'Save Changes' }));

    await waitFor(() => {
      expect(updateSpy).toHaveBeenCalledWith({
        document_id: 'kdoc_0001',
        title: 'WHO Global Report on Diabetes',
        organization: 'WHO',
        year: 2020,
        topic: 'diabetes mellitus',
        language: 'en',
      });
    });

    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(1);
    });
    expect(toastSuccess).toHaveBeenCalledTimes(1);
  });
});
