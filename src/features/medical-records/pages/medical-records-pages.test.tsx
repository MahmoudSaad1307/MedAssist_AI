import type { ReactElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import axe from 'axe-core';
import i18n from '@/core/i18n/i18n';
import { ApiError } from '@/core/api/api-error';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';
import { medicalRecordsApi } from '../api/medical-records.service';
import type { MedicalDocument } from '../models/medical-records';
import MedicalDocumentsPage from './MedicalDocumentsPage';
import DocumentDetailPage from './DocumentDetailPage';

// jsdom does not implement browser APIs used by Radix Select.
Object.defineProperties(HTMLElement.prototype, {
  hasPointerCapture: {
    configurable: true,
    value: () => false,
  },
  setPointerCapture: {
    configurable: true,
    value: () => undefined,
  },
  releasePointerCapture: {
    configurable: true,
    value: () => undefined,
  },
  scrollIntoView: {
    configurable: true,
    value: () => undefined,
  },
});

function renderFeature(ui: ReactElement, initialPath = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initialPath]}>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(async () => {
  useMockSettingsStore.setState({ latencyMs: 0 });
  await i18n.changeLanguage('en');
  document.documentElement.dir = 'ltr';
});

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  useMockSettingsStore.setState({ latencyMs: 450 });
  await i18n.changeLanguage('en');
  document.documentElement.dir = 'ltr';
});

describe('document detail page', () => {
  it('shows the processing timeline, retries a failed document and exposes the safe original placeholder', async () => {
    const user = userEvent.setup();
    const retried: MedicalDocument = {
      document_id: 'mdoc_demo_005', patient_id: 'patient_demo_001', file_name: 'sample-failed-upload.pdf', size_bytes: 92_000,
      category: 'laboratory', status: 'uploaded', uploaded_at: '2026-11-02T08:10:00+02:00', page_count: null, error_message: null,
    };
    vi.spyOn(medicalRecordsApi, 'retryDocument').mockResolvedValue(retried);
    renderFeature(
      <Routes><Route path="/medical-records/document/:documentId" element={<DocumentDetailPage />} /></Routes>,
      '/medical-records/document/mdoc_demo_005'
    );
    expect(await screen.findByRole('heading', { name: 'sample-failed-upload.pdf' })).toBeVisible();
    expect(screen.getAllByText('Failed').length).toBeGreaterThan(0);
    await user.click(screen.getByRole('button', { name: 'Retry processing' }));
    expect(await screen.findByRole('status')).toHaveTextContent('Uploaded');
    await waitFor(() => expect(screen.getByRole('heading', { name: 'sample-failed-upload.pdf' })).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Open original' }));
    expect(await screen.findByText('Original-file preview is not available in this mock workflow.')).toBeVisible();
  });

  it('does not show retry for a non-failed document', async () => {
    renderFeature(
      <Routes><Route path="/medical-records/document/:documentId" element={<DocumentDetailPage />} /></Routes>,
      '/medical-records/document/mdoc_demo_002'
    );
    expect(await screen.findByRole('heading', { name: 'sample-chemistry-report.pdf' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Retry processing' })).not.toBeInTheDocument();
  });

  it('renders document details in Arabic with RTL direction', async () => {
    await i18n.changeLanguage('ar');
    document.documentElement.dir = 'rtl';
    renderFeature(
      <Routes><Route path="/medical-records/document/:documentId" element={<DocumentDetailPage />} /></Routes>,
      '/medical-records/document/mdoc_demo_002'
    );
    expect(await screen.findByRole('heading', { name: 'sample-chemistry-report.pdf' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'معلومات الملف' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'حالة المعالجة' })).toBeVisible();
    expect(screen.queryByText('File information')).not.toBeInTheDocument();
    expect(screen.queryByText('Processing status')).not.toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
  });
});

describe('medical documents page', () => {
  it('loads real query data, filters by category and status, and exposes a captioned keyboard-scroll table', async () => {
    const user = userEvent.setup();
    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByRole('heading', { name: 'Document library' })).toBeVisible();
    expect(await screen.findByText('sample-chest-xray.png')).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Category' }));
    await user.click(screen.getByRole('option', { name: 'Imaging' }));
    expect(await screen.findByText('sample-chest-xray.png')).toBeVisible();
    await waitFor(() => expect(screen.queryByText('sample-medication-list.pdf')).not.toBeInTheDocument());
    await user.click(screen.getByRole('combobox', { name: 'Category' }));
    await user.click(screen.getByRole('option', { name: 'All categories' }));
    await user.click(screen.getByRole('combobox', { name: 'Status' }));
    await user.click(screen.getByRole('option', { name: 'Failed' }));
    expect(await screen.findByText('sample-failed-upload.pdf')).toBeVisible();
    const scrollRegion = screen.getByRole('region', { name: 'Scrollable document list table' });
    expect(scrollRegion).toHaveAttribute('tabindex', '0');
    expect(within(scrollRegion).getByText(/Uploaded medical documents/)).toBeInTheDocument();
    for (let tabCount = 0; tabCount < 10 && document.activeElement !== scrollRegion; tabCount += 1) {
      await user.tab();
    }
    expect(scrollRegion).toHaveFocus();
  });

  it('renders Arabic labels and RTL direction without English UI literals', async () => {
    await i18n.changeLanguage('ar');
    document.documentElement.dir = 'rtl';
    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByRole('heading', { name: 'مكتبة المستندات' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'المستندات الطبية' })).toBeVisible();
    for (const englishLabel of ['Medical documents', 'Document library', 'Upload document', 'Total documents', 'Laboratory reports', 'Needs review', 'All categories', 'All statuses', 'Open details']) {
      expect(screen.queryByText(englishLabel)).not.toBeInTheDocument();
    }
    expect(document.documentElement.dir).toBe('rtl');
    expect(await screen.findByRole('region', { name: 'جدول المستندات القابل للتمرير' })).toBeInTheDocument();
  });



  it('announces a stale review conflict and focuses the result after reload', async () => {
    const user = userEvent.setup();
    vi.spyOn(medicalRecordsApi, 'submitReview').mockRejectedValue(new ApiError(409, 'ALREADY_REVIEWED', 'Safe conflict'));
    const { default: LabReportReviewPage } = await import('./LabReportReviewPage');
    renderFeature(
      <Routes><Route path="/medical-records/lab-review" element={<LabReportReviewPage />} /></Routes>,
      '/medical-records/lab-review?documentId=mdoc_demo_001'
    );
    const verifyButtons = await screen.findAllByRole('button', { name: 'Verify result' });
    await user.click(verifyButtons[0]!);
    expect(await screen.findByText('A review conflict occurred. Reload the latest version.')).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent('This result changed on the server.');
    await user.click(screen.getByRole('button', { name: 'Reload latest version' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Hemoglobin' })).toHaveFocus());
  });

  it('renders all four medical-records pages in Arabic without English page headings', async () => {
    await i18n.changeLanguage('ar');
    document.documentElement.dir = 'rtl';

    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByRole('heading', { name: 'المستندات الطبية' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Medical documents' })).not.toBeInTheDocument();
    cleanup();

    renderFeature(
      <Routes><Route path="/medical-records/document/:documentId" element={<DocumentDetailPage />} /></Routes>,
      '/medical-records/document/mdoc_demo_002'
    );
    expect(await screen.findByRole('heading', { name: 'sample-chemistry-report.pdf' })).toBeVisible();
    expect(screen.getByRole('heading', { name: 'معلومات الملف' })).toBeVisible();
    expect(screen.queryByText('File information')).not.toBeInTheDocument();
    cleanup();

    const { default: LabReportReviewPage } = await import('./LabReportReviewPage');
    renderFeature(<Routes><Route path="/medical-records/lab-review" element={<LabReportReviewPage />} /></Routes>, '/medical-records/lab-review?documentId=mdoc_demo_001');
    expect(await screen.findByRole('heading', { name: 'مراجعة نتائج التحاليل المستخرجة' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Lab extraction review' })).not.toBeInTheDocument();
    cleanup();

    const { default: LabReportExplainerPage } = await import('./LabReportExplainerPage');
    renderFeature(<Routes><Route path="/medical-records/lab-explainer" element={<LabReportExplainerPage />} /></Routes>, '/medical-records/lab-explainer');
    expect(await screen.findByRole('heading', { name: 'شرح تقرير التحاليل' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'Lab report explainer' })).not.toBeInTheDocument();
  });

  it('has no axe-core structural violations in Arabic', async () => {
    await i18n.changeLanguage('ar');
    document.documentElement.dir = 'rtl';
    const { container } = renderFeature(<MedicalDocumentsPage />);
    await screen.findByRole('heading', { name: 'مكتبة المستندات' });
    await screen.findByRole('region', { name: 'جدول المستندات القابل للتمرير' });
    const results = await axe.run(container, { runOnly: { type: 'rule', values: ['heading-order', 'landmark-unique', 'landmark-one-main', 'region', 'table-fake-caption', 'aria-required-children', 'aria-required-parent', 'aria-valid-attr-value', 'label'] } });
    expect(results.violations).toEqual([]);
  });

  it('shows a localized loading state while document queries are pending', async () => {
    vi.spyOn(medicalRecordsApi, 'listDocuments').mockImplementation(() => new Promise(() => undefined));
    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByText('Loading documents…')).toBeVisible();
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('shows a recoverable error state', async () => {
    vi.spyOn(medicalRecordsApi, 'listDocuments').mockRejectedValue(new Error('synthetic sensitive detail 123')); 
    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByRole('alert')).toBeVisible();
    expect((await screen.findAllByText('—')).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: 'Try Again' })).toBeVisible();
    expect(screen.queryByText('synthetic sensitive detail 123')).not.toBeInTheDocument();
  });

  it('shows an empty state when filters return no documents', async () => {
    vi.spyOn(medicalRecordsApi, 'listDocuments').mockResolvedValue({ items: [], total: 0 });
    renderFeature(<MedicalDocumentsPage />);
    expect(await screen.findByText('No documents found')).toBeVisible();
    expect((await screen.findAllByText('0')).length).toBeGreaterThan(0);
  });
});
