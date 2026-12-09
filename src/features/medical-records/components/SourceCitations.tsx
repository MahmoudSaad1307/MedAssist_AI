import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Source } from '../models/medical-records';

export const SourceCitations: React.FC<{ sources: Source[] }> = ({ sources }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  if (sources.length === 0) return <p className="text-sm text-[var(--text-secondary)]">{t('citations.none')}</p>;
  return <section aria-label={shared('labels.sources')} className="space-y-2">
    <h4 className="text-sm font-semibold">{shared('labels.sources')}</h4>
    <ol className="list-decimal space-y-2 ps-5 text-sm">
      {sources.map((source, index) => <li key={`${source.document_id}-${source.page ?? 'na'}-${index}`}>
        <span className="font-semibold">{source.title}</span> · {source.organization} · {source.year} · {source.page === null ? t('citations.notAvailable') : shared('format.page', { count: source.page })} · {source.topic}
      </li>)}
    </ol>
  </section>;
};
