import React, { useEffect, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { useOpenOriginalDocument } from '../api/use-open-original-document';
import { useOriginalFile } from '../api/use-original-file';
import { canEmbedOriginal, previewKindForFileName } from '../models/original-preview';

interface SourceViewerProps { documentId: string; page: number; excerpt: string; testName: string; fileName?: string; }

/** Mounted only while the preview is open, so the file is requested on demand and the blob URL is revoked on close. */
const OriginalImagePreview: React.FC<{ documentId: string; testName: string }> = ({ documentId, testName }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const query = useOriginalFile(documentId, true);
  const file = query.data?.available && canEmbedOriginal(query.data.kind) ? query.data.blob : null;
  const [url, setUrl] = useState<string | null>(null);
  const [broken, setBroken] = useState(false);

  useEffect(() => {
    if (!file) return undefined;
    const objectUrl = URL.createObjectURL(file);
    setUrl(objectUrl);
    setBroken(false);
    return () => {
      URL.revokeObjectURL(objectUrl);
      setUrl(null);
    };
  }, [file]);

  if (query.isFetching && !file) return <p role="status" className="text-sm">{t('source.loading')}</p>;
  if (query.isError || broken) {
    return <div role="alert" className="space-y-2">
      <p className="text-sm">{t('source.previewFailed')}</p>
      <Button variant="outline" size="sm" onClick={() => { setBroken(false); void query.refetch(); }}>{t('source.retry')}</Button>
    </div>;
  }
  if (query.data && !file) return <p role="status" className="text-sm">{t('source.previewUnavailable')}</p>;
  if (!url) return null;
  // The scrollable preview must be reachable by keyboard.
  // eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex
  return <div tabIndex={0} role="group" aria-label={t('source.previewRegion', { testName })} className="max-h-96 overflow-auto rounded-lg border border-[var(--border-default)] focus-ring">
    <img src={url} alt={t('source.imageAlt', { testName })} onError={() => setBroken(true)} className="h-auto w-full" />
  </div>;
};

export const SourceViewer: React.FC<SourceViewerProps> = ({ documentId, page, excerpt, testName, fileName = '' }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const openOriginal = useOpenOriginalDocument();
  const [showPreview, setShowPreview] = useState(false);
  const previewId = useId();
  const embeddable = canEmbedOriginal(previewKindForFileName(fileName));
  return <section aria-label={t('source.landmark', { testName })} className="space-y-3 rounded-xl bg-[var(--surface-subtle)] p-4">
    <h3 className="text-sm font-semibold">{shared('labels.sourceExcerpt')} · {shared('format.page', { count: page })}</h3>
    <blockquote className="whitespace-pre-wrap break-words border-s-2 border-[var(--border-strong)] ps-3 text-sm leading-6">{excerpt}</blockquote>
    <div className="flex flex-wrap gap-2">
      {embeddable && <Button variant="outline" size="sm" aria-expanded={showPreview} aria-controls={previewId} onClick={() => setShowPreview((open) => !open)}>
        {showPreview ? t('source.hidePreview') : t('source.showPreview')}
      </Button>}
      <Button variant="outline" size="sm" isLoading={openOriginal.isPending} onClick={() => openOriginal.mutate({ document_id: documentId, page_number: page })}>
        {t('source.openPage', { page })}
      </Button>
    </div>
    {embeddable && <div id={previewId}>{showPreview && <OriginalImagePreview documentId={documentId} testName={testName} />}</div>}
    <p role="status" aria-live="polite" className="text-xs text-[var(--text-secondary)]">
      {openOriginal.isSuccess
        ? (openOriginal.data?.available ? t('source.opened') : t('source.unavailable'))
        : openOriginal.isError ? t('source.unavailable') : t('source.originalNote')}
    </p>
  </section>;
};
