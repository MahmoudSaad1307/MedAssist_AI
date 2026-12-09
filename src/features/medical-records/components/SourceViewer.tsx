import React from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { useOpenOriginalDocument } from '../api/use-open-original-document';

interface SourceViewerProps { documentId: string; page: number; excerpt: string; testName: string; }
export const SourceViewer: React.FC<SourceViewerProps> = ({ documentId, page, excerpt, testName }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const openOriginal = useOpenOriginalDocument();
  return <section aria-label={t('source.landmark', { testName })} className="space-y-3 rounded-xl bg-[var(--surface-subtle)] p-4">
    <h3 className="text-sm font-semibold">{shared('labels.sourceExcerpt')} · {shared('format.page', { count: page })}</h3>
    <blockquote className="whitespace-pre-wrap break-words border-s-2 border-[var(--border-strong)] ps-3 text-sm leading-6">{excerpt}</blockquote>
    <Button variant="outline" size="sm" isLoading={openOriginal.isPending} onClick={() => openOriginal.mutate({ document_id: documentId, page_number: page })}>
      {t('source.openPage', { page })}
    </Button>
    <p role="status" aria-live="polite" className="text-xs text-[var(--text-secondary)]">
      {openOriginal.isSuccess
        ? (openOriginal.data?.available ? t('source.opened') : t('source.unavailable'))
        : openOriginal.isError ? t('source.unavailable') : t('source.originalNote')}
    </p>
  </section>;
};
