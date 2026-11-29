import { useTranslation } from 'react-i18next';
import type { MedicalDocumentStatus } from '../models/medical-records';

interface DocumentStatusTimelineProps {
  status: MedicalDocumentStatus;
  uploadedAt: string;
}

const STEPS: MedicalDocumentStatus[] = ['uploaded', 'processing', 'needs_review', 'validated'];

export function DocumentStatusTimeline({ status, uploadedAt }: DocumentStatusTimelineProps) {
  const { t, i18n } = useTranslation('medicalRecordsDocs');
  const failed = status === 'failed';
  const activeIndex = STEPS.indexOf(status);
  const date = new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(uploadedAt));

  return (
    <ol aria-label={t('detail.timeline')} className="grid gap-3 sm:grid-cols-4">
      {STEPS.map((step, index) => {
        const complete = failed ? index < 2 : status === 'validated' || index <= activeIndex;
        const current = !failed && step === status;
        return (
          <li key={step} className="rounded-xl border border-[var(--border-default)] p-3" aria-current={current ? 'step' : undefined}>
            <p className="text-sm font-semibold text-[var(--text-primary)]">{t(`timeline.${step}`)}</p>
            <p className="mt-1 text-xs text-[var(--text-secondary)]">
              {index === 0 ? date : complete ? t('timeline.reached') : t('timeline.waiting')}
            </p>
            <span className="sr-only">{current ? t('timeline.current') : complete ? t('timeline.complete') : t('timeline.incomplete')}</span>
          </li>
        );
      })}
      {failed && (
        <li className="rounded-xl border border-[var(--border-default)] p-3" aria-current="step">
          <p className="text-sm font-semibold text-[var(--text-primary)]">{t('timeline.failed')}</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('timeline.current')}</p>
        </li>
      )}
    </ol>
  );
}
