import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import { ApiError } from '@/core/api/api-error';
import { medicalRecordsApi } from '../api/medical-records.service';
import type { Explanation } from '../models/medical-records';
import { PatientExplanation } from './PatientExplanation';

const explanation = (review_status: Explanation['review_status']): Explanation => ({
  explanation_id: 'explanation_test_001', patient_id: 'patient_demo_001', document_id: 'mdoc_demo_001', language: 'en',
  text: 'Synthetic explanation text.', sources: [{ document_id: 'source_001', title: 'Synthetic guide', organization: 'MedAssist', year: 2025, page: 3, topic: 'Ranges', url: null }],
  review_status, reviewed_by: null, reviewed_at: null,
});

function renderExplanation() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><main><h1>Labs</h1><h2>Explanations</h2><PatientExplanation patientId="patient_demo_001" documentId="mdoc_demo_001" observedOn="2026-11-06" /></main></QueryClientProvider>);
}

beforeEach(async () => { await i18n.changeLanguage('en'); });
afterEach(async () => { cleanup(); vi.restoreAllMocks(); await i18n.changeLanguage('en'); });

describe('patient lab explanation', () => {
  it('shows an approved explanation with its sources', async () => {
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(explanation('approved'));
    const { container } = renderExplanation();
    expect(await screen.findByText('Synthetic explanation text.')).toBeVisible();
    expect(screen.getByText('Synthetic guide')).toBeVisible();
    const result = await axe.run(container, { runOnly: { type: 'rule', values: ['heading-order', 'region', 'aria-valid-attr-value'] } });
    expect(result.violations).toEqual([]);
  });

  it.each(['pending', 'rejected'] as const)('never renders a %s explanation', async (status) => {
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(explanation(status));
    renderExplanation();
    expect(await screen.findByText('This explanation is waiting for doctor approval.')).toBeVisible();
    expect(screen.queryByText('Synthetic explanation text.')).not.toBeInTheDocument();
  });

  it('shows the waiting state for CONTENT_NOT_APPROVED', async () => {
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockRejectedValue(new ApiError(403, 'CONTENT_NOT_APPROVED', 'Not approved'));
    renderExplanation();
    expect(await screen.findByText('This explanation is waiting for doctor approval.')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows the none-yet state', async () => {
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(null);
    renderExplanation();
    expect(await screen.findByText('There is no explanation in this language yet.')).toBeVisible();
  });

  it('shows a safe error with retry', async () => {
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockRejectedValue(new ApiError(503, 'INTERNAL_ERROR', 'synthetic detail'));
    renderExplanation();
    expect(await screen.findByRole('alert')).toHaveTextContent('The explanation could not be loaded.');
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.queryByText('synthetic detail')).not.toBeInTheDocument();
  });

  it('renders the waiting state in Arabic', async () => {
    await i18n.changeLanguage('ar');
    vi.spyOn(medicalRecordsApi, 'getExplanation').mockResolvedValue(explanation('pending'));
    renderExplanation();
    expect(await screen.findByText('هذا الشرح بانتظار اعتماد الطبيب.')).toBeVisible();
  });
});
