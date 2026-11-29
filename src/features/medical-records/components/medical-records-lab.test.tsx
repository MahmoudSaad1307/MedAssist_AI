import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import i18n from '@/core/i18n/i18n';
import { ApiError } from '@/core/api/api-error';
import { ExtractionReviewCard } from './ExtractionReviewCard';
import { ExplanationDraftCard } from './ExplanationDraftCard';
import { ReferenceRangeBar } from './ReferenceRangeBar';
import { LabTrendChart } from './LabTrendChart';
import { INITIAL_LAB_EXTRACTIONS } from '../mocks/medical-records.data';
import type { Explanation, LabExtraction, ValidatedObservation } from '../models/medical-records';
import { medicalRecordsApi } from '../api/medical-records.service';
import LabReportExplainerPage from '../pages/LabReportExplainerPage';

const cloneExtraction = (index: number): LabExtraction => structuredClone(INITIAL_LAB_EXTRACTIONS[index] as LabExtraction);
const verifiedExtraction = (): LabExtraction => {
  const item = cloneExtraction(0);
  return { ...item, review: { ...item.review, status: 'verified', verified: { value_number: 13.8, unit: 'g/dL', low: 12, high: 16 }, reviewed_by: 'doctor_demo_001', reviewed_at: '2026-11-06T10:00:00+02:00' } };
};
const explanation = (status: Explanation['review_status'] = 'pending'): Explanation => ({
  explanation_id: 'explanation_test_001', patient_id: 'patient_demo_001', document_id: 'mdoc_demo_001', language: 'en',
  text: 'Synthetic source-grounded draft.', sources: [{ document_id: 'source_001', title: 'Synthetic guide', organization: 'MedAssist', year: 2025, page: 3, topic: 'Reference ranges', url: null }],
  review_status: status, reviewed_by: null, reviewed_at: null,
});
const observation = (overrides: Partial<ValidatedObservation> = {}): ValidatedObservation => ({
  observation_id: 'obs_1', patient_id: 'patient_demo_001', document_id: 'mdoc_demo_001', result_id: 'lab_demo_001', canonical_test_key: 'hemoglobin',
  test_name: 'Hemoglobin', value_number: 13.8, unit: 'g/dL', low: 12, high: 16, observed_on: '2026-11-06', range_status: 'within_range', ...overrides,
});

beforeEach(async () => { await i18n.changeLanguage('en'); document.documentElement.dir = 'ltr'; });
afterEach(async () => { cleanup(); vi.restoreAllMocks(); await i18n.changeLanguage('en'); document.documentElement.dir = 'ltr'; });

function renderReview(extraction: LabExtraction, onSubmit = vi.fn().mockResolvedValue(undefined), conflict = false) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return { ...render(<QueryClientProvider client={client}><main><ExtractionReviewCard extraction={extraction} documentName="synthetic-report.pdf" pending={false} conflict={conflict} onSubmit={onSubmit} onReload={vi.fn()} /></main></QueryClientProvider>), onSubmit };
}

describe('lab extraction review component', () => {
  it('verifies a confident extraction through the review callback', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderReview(cloneExtraction(0));
    await user.click(screen.getByRole('button', { name: 'Verify result' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ decision: 'verify', result_id: 'lab_demo_001' })));
    expect(screen.getByText('Result verified.')).toHaveAttribute('role', 'status');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hemoglobin' })).toHaveFocus());
  });

  it('gates uncertain and low-confidence verification behind an explicit acknowledgement', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderReview(cloneExtraction(1));
    const verify = screen.getByRole('button', { name: 'Verify result' });
    expect(verify).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /I checked the original report/ }));
    expect(verify).toBeEnabled();
    await user.click(verify);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ acknowledge_uncertain: true })));
  });

  it('allows an unparsed result to be verified only after the original-source acknowledgement', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderReview(cloneExtraction(3));
    const verify = screen.getByRole('button', { name: 'Verify result' });
    expect(verify).toBeDisabled();
    await user.click(screen.getByRole('checkbox', { name: /I checked the original report/ }));
    expect(verify).toBeEnabled();
    await user.click(verify);
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ decision: 'verify', acknowledge_uncertain: true })));
  });

  it('invalidates a verified result immediately when edited and saves a correction, not a verification', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderReview(verifiedExtraction());
    expect(screen.getByText(/Reviewed by doctor_demo_001 at/)).toBeVisible();
    const value = screen.getByRole('textbox', { name: 'Reviewed value' });
    await user.clear(value);
    await user.type(value, '14.2');
    expect(screen.getByText('Needs re-verification. Your edit is not a verified value.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save correction' })).toBeVisible();
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    await user.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ decision: 'correct', edit: expect.objectContaining({ value_number: 14.2 }) })));
    expect(screen.getByText('Correction saved. The result needs verification.')).toHaveAttribute('role', 'status');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hemoglobin' })).toHaveFocus());
  });

  it('requires a flag reason and supports resolving a flagged result by saving a correction', async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderReview(cloneExtraction(0));
    await user.click(screen.getByRole('button', { name: 'Flag for correction' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a reason before flagging');
    const reason = screen.getByRole('textbox', { name: 'Reason for flagging' });
    await user.type(reason, 'Unit needs confirmation');
    await user.click(screen.getByRole('button', { name: 'Flag for correction' }));
    await waitFor(() => expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ decision: 'flag', flag_reason: 'Unit needs confirmation' })));
    const flagged = cloneExtraction(0);
    flagged.review = { ...flagged.review, status: 'flagged', verified: null, flag_reason: 'Unclear scan' };
    const resolveSubmit = vi.fn().mockResolvedValue(undefined);
    renderReview(flagged, resolveSubmit);
    await user.click(screen.getByRole('button', { name: 'Save correction' }));
    await waitFor(() => expect(resolveSubmit).toHaveBeenCalledWith(expect.objectContaining({ decision: 'correct' })));
  });

  it('never presents a flagged extraction as verified and keeps original source evidence immutable', async () => {
    const user = userEvent.setup();
    const flagged = cloneExtraction(0);
    flagged.review = { ...flagged.review, status: 'flagged', verified: null, flag_reason: 'Synthetic reason' };
    const { container } = renderReview(flagged);
    expect(screen.getByText('Flagged')).toBeVisible();
    expect(container.querySelector('blockquote')).toBeVisible();
    expect(container.querySelector('blockquote')?.textContent).toBe('Hemoglobin .......... 13.8 g/dL     Reference range: 12.0 - 16.0');
    expect(container.textContent).not.toContain('14.2');
    const value = screen.getByRole('textbox', { name: 'Reviewed value' });
    await user.clear(value);
    await user.type(value, '14.2');
    expect(container.querySelector('blockquote')).toBeVisible();
    expect(container.querySelector('blockquote')?.textContent).toBe('Hemoglobin .......... 13.8 g/dL     Reference range: 12.0 - 16.0');
  });

  it('announces a safe generic failure without exposing a submitted health value', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn().mockRejectedValue(new Error('synthetic value 14.2 must not be shown'));
    renderReview(cloneExtraction(0), onSubmit);
    await user.click(screen.getByRole('button', { name: 'Verify result' }));
    expect(await screen.findByText('The review could not be saved. No change was confirmed.')).toBeVisible();
    expect(screen.queryByText(/14\.2/)).not.toBeInTheDocument();
  });


  it('announces a flag and returns focus to the extraction heading', async () => {
    const user = userEvent.setup();
    renderReview(cloneExtraction(0));
    await user.type(screen.getByRole('textbox', { name: 'Reason for flagging' }), 'Synthetic review reason');
    await user.click(screen.getByRole('button', { name: 'Flag for correction' }));
    expect(await screen.findByText('Result flagged. No verified value is available.')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hemoglobin' })).toHaveFocus());
  });

  it('shows a conflict reload action and exposes unique, labelled source/review landmarks', async () => {
    const user = userEvent.setup();
    const reload = vi.fn();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><main><ExtractionReviewCard extraction={cloneExtraction(0)} documentName="synthetic-report.pdf" pending={false} conflict onSubmit={vi.fn()} onReload={reload} /></main></QueryClientProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent('This result changed on the server');
    await user.click(screen.getByRole('button', { name: 'Reload latest version' }));
    expect(reload).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hemoglobin' })).toHaveFocus());
    expect(screen.getByRole('region', { name: 'Original source for Hemoglobin' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Review controls for Hemoglobin' })).toBeInTheDocument();
  });

  it('has no structural axe violations for the review card', async () => {
    const { container } = renderReview(cloneExtraction(0));
    const result = await axe.run(container, { runOnly: { type: 'rule', values: ['label', 'landmark-unique', 'region', 'heading-order', 'aria-valid-attr-value'] } });
    expect(result.violations).toEqual([]);
  });

  it('renders review controls in Arabic without English UI labels', async () => {
    await i18n.changeLanguage('ar'); document.documentElement.dir = 'rtl';
    renderReview(cloneExtraction(0));
    expect(screen.getByRole('button', { name: 'التحقق من النتيجة' })).toBeInTheDocument();
    expect(screen.queryByText('Verify result')).not.toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('lab explainer components', () => {
  it('always labels a pending explanation as a draft and renders its citations', () => {
    render(<ExplanationDraftCard explanation={explanation()} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={vi.fn()} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    expect(screen.getByText('AI draft · pending doctor approval')).toBeVisible();
    expect(screen.getByText(/Synthetic guide/)).toBeVisible();
    expect(screen.getByText(/This information supports review/)).toBeVisible();
  });


  it('announces draft generation and focuses the explanation heading', async () => {
    const user = userEvent.setup();
    const onGenerate = vi.fn();
    const { rerender } = render(<ExplanationDraftCard explanation={null} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={onGenerate} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    await user.click(screen.getByRole('button', { name: 'Generate explanation draft' }));
    expect(onGenerate).toHaveBeenCalledOnce();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Explanation review' })).toHaveFocus());
    rerender(<ExplanationDraftCard explanation={null} generating deciding={false} noSources={false} audience="doctor" onGenerate={onGenerate} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    rerender(<ExplanationDraftCard explanation={explanation('pending')} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={onGenerate} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    expect(await screen.findByText('Explanation draft generated. It remains pending doctor approval.')).toBeVisible();
  });

  it('declines generation when no supporting sources are found', () => {
    render(<ExplanationDraftCard explanation={null} generating={false} deciding={false} noSources audience="doctor" onGenerate={vi.fn()} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    expect(screen.getByRole('alert')).toHaveTextContent('No supporting sources were found');
  });

  it('does not render an unapproved explanation to a patient audience but allows an approved one', () => {
    const pending = render(<ExplanationDraftCard explanation={explanation('pending')} generating={false} deciding={false} noSources={false} onGenerate={vi.fn()} onDecide={vi.fn().mockResolvedValue(undefined)} audience="patient" />);
    expect(pending.container).toBeEmptyDOMElement();
    pending.unmount();
    render(<ExplanationDraftCard explanation={explanation('approved')} generating={false} deciding={false} noSources={false} onGenerate={vi.fn()} onDecide={vi.fn().mockResolvedValue(undefined)} audience="patient" />);
    expect(screen.getByText('Synthetic source-grounded draft.')).toBeVisible();
  });

  it('exposes doctor approval and rejection actions with a reason gate', async () => {
    const user = userEvent.setup();
    const decide = vi.fn().mockResolvedValue(undefined);
    render(<ExplanationDraftCard explanation={explanation()} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={vi.fn()} onDecide={decide} />);
    expect(screen.getByRole('button', { name: 'Reject' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Approve' }));
    expect(decide).toHaveBeenCalledWith('approve', null);
    expect(await screen.findByText('Explanation approved for patient visibility.')).toBeVisible();
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Explanation review' })).toHaveFocus());
  });

  it('guards empty and mixed-unit series and includes one text alternative and a table for a valid series', () => {
    const empty = render(<LabTrendChart observations={[]} seriesName="Hemoglobin" />);
    expect(screen.getByText('No validated trend points are available.')).toBeVisible();
    empty.unmount();
    render(<LabTrendChart observations={[observation(), observation({ observation_id: 'obs_2', unit: 'mmol/L' })]} seriesName="Hemoglobin" />);
    expect(screen.getByRole('status')).toHaveTextContent('Results with different units cannot be shown as one trend.');
    const { unmount } = render(<LabTrendChart observations={[observation()]} seriesName="Hemoglobin" />);
    expect(screen.getByRole('img', { name: /Trend chart for Hemoglobin/ })).toBeInTheDocument();
    expect(screen.getByRole('table')).toBeInTheDocument();
    unmount();
  });

  it('feeds the explainer only the validated-observations query result', async () => {
    vi.spyOn(medicalRecordsApi, 'getValidatedObservations').mockResolvedValue({ items: [observation()], total: 1 });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/medical-records/lab-explainer']}><LabReportExplainerPage /></MemoryRouter></QueryClientProvider>);
    expect(await screen.findByText('Doctor verified')).toBeVisible();
    expect(screen.getAllByRole('heading', { name: 'Hemoglobin' }).length).toBeGreaterThan(0);
    expect(screen.queryByText('7.4')).not.toBeInTheDocument();
  });

  it('declines an API NO_SOURCES_FOUND response without displaying generated content', async () => {
    const user = userEvent.setup();
    vi.spyOn(medicalRecordsApi, 'getValidatedObservations').mockResolvedValue({ items: [observation()], total: 1 });
    vi.spyOn(medicalRecordsApi, 'generateExplanation').mockRejectedValue(new ApiError(422, 'NO_SOURCES_FOUND', 'No validated source passages were found.'));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(<QueryClientProvider client={client}><MemoryRouter initialEntries={['/medical-records/lab-explainer']}><LabReportExplainerPage /></MemoryRouter></QueryClientProvider>);
    await user.click(await screen.findByRole('button', { name: 'Generate explanation draft' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No supporting sources were found');
    expect(await screen.findByRole('status')).toHaveTextContent('No supporting sources were found');
    expect(screen.queryByText('This is a draft summary')).not.toBeInTheDocument();
  });

  it('has no structural axe violations in the trend chart', async () => {
    const { container } = render(<main><LabTrendChart observations={[observation()]} seriesName="Hemoglobin" /></main>);
    const result = await axe.run(container, { runOnly: { type: 'rule', values: ['label', 'region', 'table-fake-caption', 'aria-valid-attr-value'] } });
    expect(result.violations).toEqual([]);
  });

  it('renders the explanation card in Arabic without English labels', async () => {
    await i18n.changeLanguage('ar'); document.documentElement.dir = 'rtl';
    render(<ExplanationDraftCard explanation={explanation()} generating={false} deciding={false} noSources={false} audience="doctor" onGenerate={vi.fn()} onDecide={vi.fn().mockResolvedValue(undefined)} />);
    expect(screen.getByText('مسودة ذكاء اصطناعي · بانتظار اعتماد الطبيب')).toBeVisible();
    expect(screen.queryByText('AI draft · pending doctor approval')).not.toBeInTheDocument();
  });

  it('renders range bar in RTL with logical positioning and handles one-sided/inverted ranges', async () => {
    await i18n.changeLanguage('ar'); document.documentElement.dir = 'rtl';
    const { container, rerender } = render(<ReferenceRangeBar value={5} unit="mg/L" range={{ low: null, high: 4, text: null }} />);
    expect(container.querySelector('[style*="inset-inline-start"]')).toBeTruthy();
    expect(container.querySelector('[style*="left:"]')).toBeNull();
    expect(screen.getByText('أعلى من النطاق المرجعي')).toBeInTheDocument();
    rerender(<ReferenceRangeBar value={3} unit="mg/L" range={{ low: 5, high: 2, text: null }} />);
    expect(screen.getByText('النطاق غير متاح')).toBeInTheDocument();
  });
});
