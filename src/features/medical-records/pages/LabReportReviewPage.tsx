import React, { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useDocumentExtractions, useDocuments, useSubmitReview } from '../api/medical-records.queries';
import type { LabExtraction, ReviewSubmission } from '../models/medical-records';
import { isReviewConflict } from '../models/lab-logic';
import { buildLabPageLink } from '../models/lab-links';
import { ExtractionReviewCard } from '../components/ExtractionReviewCard';

const LabReportReviewPage: React.FC = () => {
  const { t } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const [searchParams, setSearchParams] = useSearchParams();
  const patientFilter = searchParams.get('patient')?.trim() || undefined;
  const documentsQuery = useDocuments({ patient_id: patientFilter, category: 'laboratory', page: 1, page_size: 100 });
  const documents = documentsQuery.data?.items ?? [];
  const requestedId = searchParams.get('documentId') ?? '';
  const selectedDocument = documents.find((document) => document.document_id === requestedId) ?? documents[0];
  const selectedDocumentId = selectedDocument?.document_id ?? '';
  const extractionsQuery = useDocumentExtractions(selectedDocumentId, Boolean(selectedDocumentId));
  const reviewMutation = useSubmitReview();
  const [conflictResultIds, setConflictResultIds] = useState<string[]>([]);
  const [announcement, setAnnouncement] = useState('');
  const extractions = useMemo(() => extractionsQuery.data ?? [], [extractionsQuery.data]);
  const pendingCount = useMemo(() => extractions.filter((item) => item.review.status === 'pending' || item.review.status === 'corrected').length, [extractions]);

  useEffect(() => {
    if (selectedDocumentId && selectedDocumentId !== requestedId) {
      const next = new URLSearchParams(searchParams);
      next.set('documentId', selectedDocumentId);
      setSearchParams(next, { replace: true });
    }
  }, [requestedId, searchParams, selectedDocumentId, setSearchParams]);

  const selectDocument = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('documentId', value); else next.delete('documentId');
    setSearchParams(next);
    setConflictResultIds([]);
  };

  const submit = async (submission: ReviewSubmission): Promise<void> => {
    setAnnouncement(t('announcements.saving'));
    try {
      await reviewMutation.mutateAsync(submission);
      setConflictResultIds((current) => current.filter((id) => id !== submission.result_id));
      setAnnouncement('');
      await extractionsQuery.refetch();
    } catch (error) {
      if (isReviewConflict(error)) {
        setConflictResultIds((current) => current.includes(submission.result_id) ? current : [...current, submission.result_id]);
        setAnnouncement(t('announcements.conflict'));
      } else {
        setAnnouncement('');
      }
      throw error;
    }
  };

  if (documentsQuery.isLoading) return <div role="status" aria-live="polite" className="p-6">{t('states.loadingDocuments')}</div>;
  if (documentsQuery.isError) return <ErrorState error={documentsQuery.error} title={t('states.errorTitle')} onRetry={() => void documentsQuery.refetch()} />;

  return <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-bold text-[var(--text-primary)]">{t('review.title')}</h1><p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">{t('review.intro')}</p></div>
      <Link to={buildLabPageLink('lab-explainer', { documentId: selectedDocumentId, patientId: selectedDocument?.patient_id })} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-semibold">{t('review.openExplainer')}</Link>
    </header>
    <section className="rounded-2xl border border-amber-500/40 p-4" aria-labelledby="review-safety-heading">
      <h2 id="review-safety-heading" className="font-semibold">{t('review.safetyHeading')}</h2><p className="mt-1 text-sm">{shared('messages.doctorReviewRequired')}</p>
      <p className="mt-2 text-xs text-[var(--text-secondary)]">{t('review.pendingCount', { count: pendingCount })}</p>
    </section>
    <div className="max-w-xl space-y-1">
      <label htmlFor="lab-document-select" className="block text-sm font-semibold">{t('review.documentSelector')}</label>
      <select id="lab-document-select" value={selectedDocumentId} onChange={(event) => selectDocument(event.target.value)} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-sm">
        {documents.map((document) => <option key={document.document_id} value={document.document_id}>{document.file_name}</option>)}
      </select>
    </div>
    {!selectedDocument ? <EmptyState title={t('states.noDocumentsTitle')} description={shared('messages.noDocuments')} /> : (
      <QueryBoundary<LabExtraction[]> query={extractionsQuery} emptyTitle={t('states.noExtractionsTitle')} emptyDescription={shared('messages.noExtractions')}>
        {(items) => <div className="space-y-4">
          {items.map((extraction) => <ExtractionReviewCard key={extraction.result_id} extraction={extraction} documentName={selectedDocument.file_name} pending={reviewMutation.isPending} conflict={conflictResultIds.includes(extraction.result_id)} onSubmit={submit} onReload={() => { setConflictResultIds((current) => current.filter((id) => id !== extraction.result_id)); void extractionsQuery.refetch(); }} />)}
        </div>}
      </QueryBoundary>
    )}
    <p role="status" aria-live="polite" aria-atomic="true" className="sr-only">{announcement}</p>
    <footer className="rounded-xl border border-[var(--border-default)] p-4 text-xs leading-5 text-[var(--text-secondary)]">{t('review.footer')}</footer>
    <Button variant="outline" onClick={() => void extractionsQuery.refetch()} disabled={!selectedDocumentId}>{t('review.refresh')}</Button>
  </div>;
};

export default LabReportReviewPage;
