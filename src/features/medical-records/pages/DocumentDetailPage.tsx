import { Link, useParams } from 'react-router-dom';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/core/api/api-error';
import { ArrowLeft, ExternalLink, RotateCcw } from 'lucide-react';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { Button } from '@/shared/ui/Button';
import { useDocument, useRetryDocument } from '../api/medical-records.queries';
import { useOpenOriginalDocument } from '../api/use-open-original-document';
import { DocumentCategoryBadge } from '../components/DocumentCategoryBadge';
import { CategorySuggestion } from '../components/CategorySuggestion';
import { canOpenLabReview } from '../models/document-suggestion';
import { buildLabPageLink } from '../models/lab-links';
import { DocumentStatusBadge } from '../components/DocumentStatusBadge';
import { DocumentStatusTimeline } from '../components/DocumentStatusTimeline';

export default function DocumentDetailPage() {
  const { documentId = '' } = useParams<{ documentId: string }>();
  const { t, i18n } = useTranslation('medicalRecordsDocs');
  const { t: tShared } = useTranslation('medicalRecords');
  const { t: tLab } = useTranslation('medicalRecordsLab');
  const query = useDocument(documentId);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const retry = useRetryDocument();
  const openOriginal = useOpenOriginalDocument();
  const boundaryQuery = query.isError && !(query.error instanceof ApiError)
    ? { ...query, error: new ApiError(500, 'INTERNAL_ERROR', 'The document could not be loaded.') }
    : query;

  return (
    <main className="mx-auto max-w-4xl space-y-6 p-4 sm:p-6 lg:p-8">
      <Link to="/medical-records" className="inline-flex min-h-[44px] items-center gap-2 text-sm font-semibold text-teal-700 hover:underline focus-ring dark:text-teal-300">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" />{t('detail.back')}
      </Link>
      <QueryBoundary
        query={boundaryQuery}
        loadingFallback={<p role="status" aria-live="polite" className="rounded-xl border border-[var(--border-default)] p-6 text-center text-sm text-[var(--text-secondary)]">{t('detail.loading')}</p>}
        errorTitle={t('detail.errorTitle')}
      >
        {(document) => (
          <div className="space-y-6">
            <header className="space-y-2">
              <h1 ref={headingRef} tabIndex={-1} className="break-words text-2xl font-bold text-[var(--text-primary)] focus:outline-none">{document.file_name}</h1>
              <div className="flex flex-wrap items-center gap-2"><DocumentCategoryBadge category={document.category} /><DocumentStatusBadge status={document.status} /></div>
            </header>

            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5" aria-labelledby="document-metadata-heading">
              <h2 id="document-metadata-heading" className="mb-4 font-bold text-[var(--text-primary)]">{t('detail.metadata')}</h2>
              <dl className="grid gap-4 sm:grid-cols-2">
                <div><dt className="text-xs text-[var(--text-secondary)]">{t('detail.fileName')}</dt><dd className="mt-1 break-all text-sm font-medium text-[var(--text-primary)]">{document.file_name}</dd></div>
                <div><dt className="text-xs text-[var(--text-secondary)]">{t('detail.fileSize')}</dt><dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">{new Intl.NumberFormat(i18n.language, { style: 'unit', unit: 'megabyte', unitDisplay: 'short', maximumFractionDigits: 2 }).format(document.size_bytes / (1024 * 1024))}</dd></div>
                <div><dt className="text-xs text-[var(--text-secondary)]">{t('detail.uploadedAt')}</dt><dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">{new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(document.uploaded_at))}</dd></div>
                <div><dt className="text-xs text-[var(--text-secondary)]">{t('detail.pages')}</dt><dd className="mt-1 text-sm font-medium text-[var(--text-primary)]">{document.page_count ?? t('detail.notAvailable')}</dd></div>
              </dl>
            </section>

            <section className="space-y-3" aria-labelledby="document-status-heading">
              <h2 id="document-status-heading" className="font-bold text-[var(--text-primary)]">{t('detail.processingStatus')}</h2>
              <DocumentStatusTimeline status={document.status} uploadedAt={document.uploaded_at} />
              {(document.error_message || document.status === 'failed') && (
                <div className="space-y-3 rounded-xl border border-[var(--border-default)] p-4" role="alert">
                  <p className="text-sm text-[var(--text-primary)]">{t('detail.processingError')}</p>
                  {document.error_message && <p className="text-sm text-[var(--text-secondary)]">{t('detail.genericProcessingError')}</p>}
                  {document.status === 'failed' && (
                    <Button type="button" variant="outline" isLoading={retry.isPending} leftIcon={<RotateCcw className="h-4 w-4" />} onClick={() => retry.mutate(document.document_id, { onSuccess: async () => { await query.refetch(); requestAnimationFrame(() => headingRef.current?.focus()); } })}>
                      {t('detail.retry')}
                    </Button>
                  )}
                  {retry.isError && <p className="text-sm text-rose-700 dark:text-rose-300">{t('detail.retryFailed')}</p>}
                </div>
              )}
            </section>

            <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5" aria-labelledby="document-classification-heading">
              <h2 id="document-classification-heading" className="font-bold text-[var(--text-primary)]">{t('detail.classification')}</h2>
              <p className="mt-2 text-sm text-[var(--text-secondary)]">{t('detail.classificationDescription')}</p>
              <div className="mt-3"><DocumentCategoryBadge category={document.category} /></div>
              <CategorySuggestion document={document} />
            </section>

            <div className="flex flex-wrap gap-3">
              {canOpenLabReview(document) && (
                <Link to={buildLabPageLink('lab-review', { documentId: document.document_id, patientId: document.patient_id })} className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800 focus-ring">{t('detail.reviewLink')}</Link>
              )}
              <Button type="button" variant="outline" leftIcon={<ExternalLink className="h-4 w-4" />} onClick={() => openOriginal.mutate({ document_id: document.document_id, page_number: 1 })}>{t('detail.openOriginal')}</Button>
            </div>
            {(openOriginal.isSuccess || openOriginal.isError) && <p role="status" aria-live="polite" className="text-sm text-[var(--text-secondary)]">{openOriginal.data?.available ? tLab('source.opened') : t('detail.originalUnavailable')}</p>}
            {retry.isSuccess && <p role="status" aria-live="polite" className="text-sm text-[var(--text-secondary)]">{tShared('documentStatus.uploaded')}</p>}
          </div>
        )}
      </QueryBoundary>
    </main>
  );
}
