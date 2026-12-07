import React, { useEffect, useId, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import type { LabExtraction, ReviewSubmission } from '../models/medical-records';
import { buildLabExtractionEdit, canVerifyCurrentDraft, correctionDiffersFromExtraction, getEffectiveReviewStatus, hasReviewDraftChanged, requiresUncertaintyAcknowledgement } from '../models/lab-logic';
import { ConfidenceBadge } from './ConfidenceBadge';
import { SourceViewer } from './SourceViewer';

interface ExtractionReviewCardProps {
  extraction: LabExtraction;
  documentName: string;
  pending: boolean;
  conflict: boolean;
  onSubmit: (submission: ReviewSubmission) => Promise<void>;
  onReload: () => void;
}

export const ExtractionReviewCard: React.FC<ExtractionReviewCardProps> = ({ extraction, documentName, pending, conflict, onSubmit, onReload }) => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const prefix = useId();
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [value, setValue] = useState(extraction.review.verified?.value_number?.toString() ?? extraction.extracted.value_text);
  const [unit, setUnit] = useState(extraction.review.verified?.unit ?? extraction.extracted.unit ?? '');
  const [low, setLow] = useState(extraction.review.verified?.low?.toString() ?? extraction.reference_range.low?.toString() ?? '');
  const [high, setHigh] = useState(extraction.review.verified?.high?.toString() ?? extraction.reference_range.high?.toString() ?? '');
  const [acknowledged, setAcknowledged] = useState(false);
  const [flagReason, setFlagReason] = useState(extraction.review.flag_reason ?? '');
  const [announcement, setAnnouncement] = useState('');
  const [validationError, setValidationError] = useState('');

  useEffect(() => {
    setValue(extraction.review.verified?.value_number?.toString() ?? extraction.extracted.value_text);
    setUnit(extraction.review.verified?.unit ?? extraction.extracted.unit ?? '');
    setLow(extraction.review.verified?.low?.toString() ?? extraction.reference_range.low?.toString() ?? '');
    setHigh(extraction.review.verified?.high?.toString() ?? extraction.reference_range.high?.toString() ?? '');
    setFlagReason(extraction.review.flag_reason ?? '');
    setAcknowledged(false);
  }, [extraction]);

  const editCandidate = buildLabExtractionEdit(value, unit, low, high);
  const changed = hasReviewDraftChanged(extraction, { value, unit, low, high });
  const needsAcknowledgement = requiresUncertaintyAcknowledgement(extraction);
  const validEdit = editCandidate !== null;
  const displayStatus = getEffectiveReviewStatus(extraction, changed);
  const canVerifyNow = canVerifyCurrentDraft(extraction, { acknowledgeUncertain: acknowledged, hasUnsavedChanges: changed, editIsValid: validEdit });
  const statusText = useMemo(() => shared(`reviewStatus.${displayStatus}`), [displayStatus, shared]);

  const focusAfterAction = (message: string) => {
    setAnnouncement(message);
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  const saveCorrection = async () => {
    setValidationError('');
    if (!editCandidate) { setValidationError(t('validation.invalidCorrection')); return; }
    if (correctionDiffersFromExtraction(extraction, editCandidate) && !window.confirm(t('validation.confirmChangedValue'))) return;
    try { await onSubmit({ patient_id: extraction.patient_id, result_id: extraction.result_id, expected_version: extraction.version, decision: 'correct', edit: editCandidate, flag_reason: null, acknowledge_uncertain: false }); focusAfterAction(t('announcements.corrected')); } catch { setAnnouncement(t('announcements.failed')); requestAnimationFrame(() => headingRef.current?.focus()); }
  };
  const verify = async () => {
    setValidationError('');
    if (!canVerifyNow) { setValidationError(t('validation.acknowledgementRequired')); return; }
    try { await onSubmit({ patient_id: extraction.patient_id, result_id: extraction.result_id, expected_version: extraction.version, decision: 'verify', edit: null, flag_reason: null, acknowledge_uncertain: acknowledged }); focusAfterAction(t('announcements.verified')); } catch { setAnnouncement(t('announcements.failed')); requestAnimationFrame(() => headingRef.current?.focus()); }
  };
  const reloadLatest = () => {
    onReload();
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  const flag = async () => {
    setValidationError('');
    if (!flagReason.trim()) { setValidationError(t('validation.flagReasonRequired')); return; }
    try { await onSubmit({ patient_id: extraction.patient_id, result_id: extraction.result_id, expected_version: extraction.version, decision: 'flag', edit: null, flag_reason: flagReason.trim(), acknowledge_uncertain: false }); focusAfterAction(t('announcements.flagged')); } catch { setAnnouncement(t('announcements.failed')); requestAnimationFrame(() => headingRef.current?.focus()); }
  };

  return <article className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 sm:p-5">
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 ref={headingRef} tabIndex={-1} className="font-bold text-[var(--text-primary)] focus:outline-none">{extraction.test_name}</h2>
        <p className="mt-1 text-xs text-[var(--text-secondary)]">{documentName} · {shared('format.page', { count: extraction.source_page })}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2"><span className="rounded-full border border-[var(--border-default)] px-2.5 py-1 text-xs font-semibold">{statusText}</span><ConfidenceBadge confidence={extraction.confidence} uncertain={extraction.is_uncertain} /></div>
    </header>
    <div className="grid gap-4 lg:grid-cols-2">
      <SourceViewer documentId={extraction.document_id} page={extraction.source_page} excerpt={extraction.source_excerpt} testName={extraction.test_name} fileName={documentName} />
      <section aria-label={t('review.extractionLandmark', { testName: extraction.test_name })} className="space-y-3">
        <div className="rounded-xl border border-[var(--border-default)] p-3">
          <p className="text-xs text-[var(--text-secondary)]">{t('review.extractedValue')}</p>
          <p className="mt-1 text-lg font-bold tabular-nums">{extraction.extracted.value_text} {extraction.extracted.unit}</p>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">{t('review.originalRange')}: {extraction.reference_range.text ?? shared('rangeStatus.unknown')}</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs font-semibold" htmlFor={`${prefix}-value`}>{t('review.value')}
            <input id={`${prefix}-value`} value={value} inputMode="decimal" onChange={(event) => setValue(event.target.value)} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm font-normal" />
          </label>
          <label className="space-y-1 text-xs font-semibold" htmlFor={`${prefix}-unit`}>{t('review.unit')}
            <input id={`${prefix}-unit`} value={unit} onChange={(event) => setUnit(event.target.value)} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm font-normal" />
          </label>
          <label className="space-y-1 text-xs font-semibold" htmlFor={`${prefix}-low`}>{t('review.rangeLow')}
            <input id={`${prefix}-low`} value={low} inputMode="decimal" onChange={(event) => setLow(event.target.value)} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm font-normal" />
          </label>
          <label className="space-y-1 text-xs font-semibold" htmlFor={`${prefix}-high`}>{t('review.rangeHigh')}
            <input id={`${prefix}-high`} value={high} inputMode="decimal" onChange={(event) => setHigh(event.target.value)} className="min-h-11 w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm font-normal" />
          </label>
        </div>
        {extraction.review.status === 'verified' && changed && <p className="rounded-lg border border-amber-500/40 p-3 text-sm" role="status">{t('review.needsReverification')}</p>}
        {extraction.review.status === 'flagged' && <p className="rounded-lg border border-amber-500/40 p-3 text-sm">{t('review.flaggedReason', { reason: extraction.review.flag_reason ?? '' })}</p>}
        {extraction.review.reviewed_by && extraction.review.reviewed_at && <p className="text-xs text-[var(--text-secondary)]">{t('review.reviewedBy', { reviewer: extraction.review.reviewed_by, timestamp: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(extraction.review.reviewed_at)) })}</p>}
        {needsAcknowledgement && <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={acknowledged} onChange={(event) => setAcknowledged(event.target.checked)} className="mt-1 size-4" /> <span>{t('review.acknowledgeOriginal')}</span></label>}
        <label className="block space-y-1 text-xs font-semibold" htmlFor={`${prefix}-flag`}>{t('review.flagReason')}
          <textarea id={`${prefix}-flag`} value={flagReason} onChange={(event) => setFlagReason(event.target.value)} rows={2} className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-sm font-normal" />
        </label>
        {validationError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{validationError}</p>}
        {conflict && <div className="rounded-lg border border-amber-500/40 p-3" role="alert"><p className="text-sm">{t('review.conflict')}</p><Button className="mt-2" size="sm" variant="outline" onClick={reloadLatest}>{t('review.reloadLatest')}</Button></div>}
        <div className="flex flex-wrap gap-2">
          {changed || extraction.review.status === 'flagged' ? <Button size="sm" onClick={() => void saveCorrection()} isLoading={pending} disabled={!validEdit}>{t('review.saveCorrection')}</Button> : <Button size="sm" onClick={() => void verify()} isLoading={pending} disabled={!canVerifyNow}>{t('review.verify')}</Button>}
          <Button size="sm" variant="outline" onClick={() => void flag()} isLoading={pending}>{t('review.flag')}</Button>
        </div>
        <p className="text-xs text-[var(--text-secondary)]">{statusText} · {t('review.version', { version: extraction.version })}</p>
      </section>
    </div>
    <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>
  </article>;
};
