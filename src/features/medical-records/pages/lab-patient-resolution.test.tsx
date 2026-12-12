import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';
import { medicalRecordsApi } from '../api/medical-records.service';
import type { MedicalDocument, ValidatedObservation } from '../models/medical-records';
import LabReportExplainerPage from './LabReportExplainerPage';
import LabReportReviewPage from './LabReportReviewPage';

// A patient that is not the mock-mode default, so a fallback to the default would be caught.
const OTHER_PATIENT = 'patient_other_002';

const otherDocument: MedicalDocument = {
  document_id: 'mdoc_other_001', patient_id: OTHER_PATIENT, file_name: 'synthetic-other-report.pdf', size_bytes: 1_000,
  category: 'laboratory', status: 'validated', uploaded_at: '2026-11-02T08:10:00+02:00', page_count: 1, error_message: null,
};
const otherObservation: ValidatedObservation = {
  observation_id: 'obs_other_1', patient_id: OTHER_PATIENT, document_id: 'mdoc_other_001', result_id: 'lab_other_001', canonical_test_key: 'hemoglobin',
  test_name: 'Hemoglobin', value_number: 13.8, unit: 'g/dL', low: 12, high: 16, observed_on: '2026-11-06', range_status: 'within_range',
};

function renderAt(ui: ReactElement, path: string, route: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={ui} /></Routes></MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  useMockSettingsStore.setState({ latencyMs: 0 });
  await i18n.changeLanguage('en');
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  useMockSettingsStore.setState({ latencyMs: 450 });
  await i18n.changeLanguage('en');
});

describe('lab pages use the document\u2019s own patient', () => {
  it('opens the explainer on the document patient when the link has no ?patient=', async () => {
    vi.spyOn(medicalRecordsApi, 'getDocument').mockResolvedValue(otherDocument);
    const observations = vi.spyOn(medicalRecordsApi, 'getValidatedObservations').mockResolvedValue({ items: [otherObservation], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getTrend').mockResolvedValue({ canonical_test_key: 'hemoglobin', items: [otherObservation], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(null);

    renderAt(<LabReportExplainerPage />, '/medical-records/lab-explainer?documentId=mdoc_other_001', '/medical-records/lab-explainer');

    expect(await screen.findByText('Doctor verified')).toBeVisible();
    expect(observations).toHaveBeenCalledWith(OTHER_PATIENT);
    expect(observations).not.toHaveBeenCalledWith('patient_demo_001');
    expect(observations).not.toHaveBeenCalledWith('');
  });

  it('sends the explainer back to the review page with the same document and patient', async () => {
    vi.spyOn(medicalRecordsApi, 'getDocument').mockResolvedValue(otherDocument);
    vi.spyOn(medicalRecordsApi, 'getValidatedObservations').mockResolvedValue({ items: [otherObservation], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getTrend').mockResolvedValue({ canonical_test_key: 'hemoglobin', items: [otherObservation], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(null);

    renderAt(<LabReportExplainerPage />, '/medical-records/lab-explainer?documentId=mdoc_other_001', '/medical-records/lab-explainer');
    await screen.findByText('Doctor verified');

    expect(screen.getByRole('link', { name: /back to extraction review/i })).toHaveAttribute(
      'href',
      '/medical-records/lab-review?documentId=mdoc_other_001&patient=patient_other_002',
    );
  });

  it('links the review page to the explainer with the selected document\u2019s patient', async () => {
    vi.spyOn(medicalRecordsApi, 'listDocuments').mockResolvedValue({ items: [otherDocument], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getDocumentExtractions').mockResolvedValue([]);

    renderAt(<LabReportReviewPage />, '/medical-records/lab-review', '/medical-records/lab-review');

    await waitFor(() =>
      expect(screen.getByRole('link', { name: /open lab explainer/i })).toHaveAttribute(
        'href',
        '/medical-records/lab-explainer?documentId=mdoc_other_001&patient=patient_other_002',
      ),
    );
  });

  it('keeps an explicit ?patient= filter when the review page selects its first document', async () => {
    const list = vi.spyOn(medicalRecordsApi, 'listDocuments').mockResolvedValue({ items: [otherDocument], total: 1 });
    vi.spyOn(medicalRecordsApi, 'getDocumentExtractions').mockResolvedValue([]);

    renderAt(<LabReportReviewPage />, `/medical-records/lab-review?patient=${OTHER_PATIENT}`, '/medical-records/lab-review');

    await waitFor(() => expect(screen.getByRole('combobox')).toHaveValue('mdoc_other_001'));
    // Before the fix the auto-select rewrote the URL without ?patient=, which re-queried every patient's documents.
    expect(list.mock.calls.every(([filters]) => filters?.patient_id === OTHER_PATIENT)).toBe(true);
  });
});
