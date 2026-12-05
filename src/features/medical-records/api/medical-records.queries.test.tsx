import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import type { PropsWithChildren } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';
import { resetMedicalRecordsMock } from './medical-records.mock';
import { useDocuments, useUploadDocument } from './medical-records.queries';

function createWrapper() {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
  return ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
}

const resetTestState = (): void => {
  resetMedicalRecordsMock();
  useMockSettingsStore.setState({ latencyMs: 0, forcedErrorCode: null, endpointModes: {} });
};

beforeEach(resetTestState);
afterEach(resetTestState);

describe('medical records TanStack Query hooks', () => {
  it('loads document lists through the service', async () => {
    const { result } = renderHook(
      () => useDocuments({ patient_id: 'patient_demo_001' }),
      { wrapper: createWrapper() }
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.total).toBeGreaterThan(0);
  });

  it('exposes upload progress and a cancel action', async () => {
    const { result } = renderHook(() => useUploadDocument(), { wrapper: createWrapper() });
    const file = new File(['synthetic report'], 'hook-upload.pdf', { type: 'application/pdf' });
    let uploadedDocumentId = '';
    await act(async () => {
      const document = await result.current.mutateAsync({
        file,
        patient_id: 'patient_demo_001',
        category: 'laboratory',
      });
      uploadedDocumentId = document.document_id;
    });
    expect(result.current.progress).toBe(100);
    expect(uploadedDocumentId).toContain('mdoc_demo_');
    expect(typeof result.current.cancel).toBe('function');
  });
});
