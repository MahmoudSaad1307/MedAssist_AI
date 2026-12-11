import { useState } from 'react';
import { FileText, FolderOpen } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/core/api/api-error';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/Select';
import { useDocuments } from '../api/medical-records.queries';
import { useActivePatientId } from '../api/use-active-patient-id';
import { UploadPanel } from '../components/UploadPanel';
import { PatientPicker } from '../components/PatientPicker';
import { DocumentTable } from '../components/DocumentTable';
import type { MedicalDocumentCategory, MedicalDocumentStatus } from '../models/medical-records';

const PAGE_SIZE = 8;

export default function MedicalDocumentsPage() {
  const { t } = useTranslation('medicalRecordsDocs');
  const { t: tShared } = useTranslation('medicalRecords');
  const patientId = useActivePatientId();
  const [category, setCategory] = useState<MedicalDocumentCategory | ''>('');
  const [status, setStatus] = useState<MedicalDocumentStatus | ''>('');
  const [page, setPage] = useState(1);
  const listQuery = useDocuments({
    patient_id: patientId,
    ...(category ? { category } : {}),
    ...(status ? { status } : {}),
    page,
    page_size: PAGE_SIZE,
  });
  const statsQuery = useDocuments({ patient_id: patientId, page: 1, page_size: 1000 });
  const boundaryQuery = listQuery.isError && !(listQuery.error instanceof ApiError)
    ? { ...listQuery, error: new ApiError(500, 'INTERNAL_ERROR', 'The document list could not be loaded.') }
    : listQuery;
  const totalPages = Math.max(1, Math.ceil((listQuery.data?.total ?? 0) / PAGE_SIZE));
  const stats = statsQuery.data?.items ?? [];

  const updateCategory = (value: string) => { setCategory(value as MedicalDocumentCategory | ''); setPage(1); };
  const updateStatus = (value: string) => { setStatus(value as MedicalDocumentStatus | ''); setPage(1); };

  return (
    <main className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">{t('page.title')}</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">{t('page.description')}</p>
        </div>
        <Link to={patientId ? `/medical-records/lab-review?patient=${encodeURIComponent(patientId)}` : '/medical-records/lab-review'} className="inline-flex min-h-[44px] items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring">
          <FileText className="h-4 w-4" aria-hidden="true" />{t('page.reviewResults')}
        </Link>
      </header>

      <PatientPicker />

      {!patientId ? null : (<>
      <section aria-label={t('stats.title')} className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">{t('stats.total')}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{statsQuery.isSuccess ? statsQuery.data.total : '—'}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">{t('stats.laboratory')}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{statsQuery.isSuccess ? stats.filter((item) => item.category === 'laboratory').length : '—'}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
          <p className="text-xs text-[var(--text-secondary)]">{t('stats.needsReview')}</p>
          <p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{statsQuery.isSuccess ? stats.filter((item) => item.status === 'needs_review').length : '—'}</p>
        </div>
      </section>

      <UploadPanel patientId={patientId} />

      <section className="space-y-4" aria-labelledby="documents-heading">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="flex items-center gap-2">
            <FolderOpen className="h-5 w-5 text-teal-700 dark:text-teal-300" aria-hidden="true" />
            <h2 id="documents-heading" className="font-bold text-[var(--text-primary)]">{t('library.title')}</h2>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
              <span>{t('filters.category')}</span>
              <Select value={category || 'all'} onValueChange={(value) => updateCategory(value === 'all' ? '' : value)}>
                <SelectTrigger aria-label={t('filters.category')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.allCategories')}</SelectItem>
                  {(['laboratory', 'imaging', 'medication', 'clinical_history'] as const).map((value) => <SelectItem key={value} value={value}>{tShared(`categories.${value}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
            <label className="space-y-1 text-xs font-semibold text-[var(--text-secondary)]">
              <span>{t('filters.status')}</span>
              <Select value={status || 'all'} onValueChange={(value) => updateStatus(value === 'all' ? '' : value)}>
                <SelectTrigger aria-label={t('filters.status')}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.allStatuses')}</SelectItem>
                  {(['uploaded', 'processing', 'needs_review', 'validated', 'failed'] as const).map((value) => <SelectItem key={value} value={value}>{tShared(`documentStatus.${value}`)}</SelectItem>)}
                </SelectContent>
              </Select>
            </label>
          </div>
        </div>

        <QueryBoundary
          query={boundaryQuery}
          loadingFallback={<p role="status" aria-live="polite" className="rounded-xl border border-[var(--border-default)] p-6 text-center text-sm text-[var(--text-secondary)]">{t('library.loading')}</p>}
          isEmpty={(data) => data.items.length === 0}
          emptyFallback={<EmptyState icon={FolderOpen} title={t('library.emptyTitle')} description={t('library.emptyDescription')} />}
          errorTitle={t('library.errorTitle')}
        >
          {(data) => (
            <div className="space-y-4">
              <DocumentTable documents={[...data.items].sort((left, right) => new Date(right.uploaded_at).getTime() - new Date(left.uploaded_at).getTime())} />
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[var(--text-secondary)]" aria-live="polite">{t('pagination.summary', { count: data.total, page, pages: totalPages })}</p>
                <div className="flex gap-2">
                  <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((current) => Math.max(1, current - 1))}>{t('pagination.previous')}</Button>
                  <Button variant="outline" size="sm" disabled={page >= totalPages} onClick={() => setPage((current) => Math.min(totalPages, current + 1))}>{t('pagination.next')}</Button>
                </div>
              </div>
            </div>
          )}
        </QueryBoundary>
      </section>
      </>)}
    </main>
  );
}
