import React from 'react';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/core/api/api-error';
import { Button } from '@/shared/ui/Button';
import { useExplanation } from '../api/medical-records.queries';
import { SourceCitations } from './SourceCitations';

interface PatientExplanationProps { patientId: string; documentId: string; observedOn: string; }

/**
 * Patient view of one report's explanation. Only an approved explanation is ever rendered, and never from
 * cache before the server has answered again: approval can be withdrawn when verified values change.
 */
export const PatientExplanation: React.FC<PatientExplanationProps> = ({ patientId, documentId, observedOn }) => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const language = i18n.language.startsWith('ar') ? 'ar' : 'en';
  const query = useExplanation(patientId, documentId, true, language);
  const waiting = query.error instanceof ApiError && query.error.code === 'CONTENT_NOT_APPROVED';
  const explanation = query.data?.review_status === 'approved' ? query.data : null;

  const body = () => {
    if (!query.isFetchedAfterMount) return <p role="status" className="text-sm">{t('states.loadingExplanation')}</p>;
    if (waiting) return <p role="status" className="text-sm">{t('patient.waiting')}</p>;
    if (query.isError) {
      return <div role="alert" className="space-y-2">
        <p className="text-sm">{t('patient.error')}</p>
        <Button size="sm" variant="outline" onClick={() => void query.refetch()}>{t('source.retry')}</Button>
      </div>;
    }
    if (!query.data) return <p className="text-sm">{t('patient.none')}</p>;
    if (!explanation) return <p role="status" className="text-sm">{t('patient.waiting')}</p>;
    return <div className="space-y-4">
      <p className="text-xs font-semibold">{t('patient.approved')}</p>
      <p lang={explanation.language} dir={explanation.language === 'ar' ? 'rtl' : 'ltr'} className="max-w-prose whitespace-pre-wrap text-sm leading-7">{explanation.text}</p>
      <SourceCitations sources={explanation.sources} />
      <p className="text-xs text-[var(--text-secondary)]">{t('patient.safety')}</p>
    </div>;
  };

  return <article className="space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
    <h3 className="text-sm font-bold">{t('patient.reportHeading', { date: observedOn })}</h3>
    {body()}
  </article>;
};
