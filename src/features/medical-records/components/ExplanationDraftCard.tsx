import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import type { Explanation } from '../models/medical-records';
import { isPatientVisible } from '../models/lab-logic';
import { MAX_EXPLANATION_TEXT_LENGTH } from '../models/medical-records.schemas';
import { ApprovalStatusBadge } from './ApprovalStatusBadge';
import { SourceCitations } from './SourceCitations';

interface ExplanationDraftCardProps {
  explanation: Explanation | null;
  generating: boolean;
  deciding: boolean;
  noSources: boolean;
  onGenerate: () => void;
  onDecide: (decision: 'approve' | 'reject' | 'edit', reason: string | null, editedText?: string) => Promise<void>;
  audience: 'doctor' | 'patient';
}

export const ExplanationDraftCard: React.FC<ExplanationDraftCardProps> = ({ explanation, generating, deciding, noSources, onGenerate, onDecide, audience }) => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const [rejectReason, setRejectReason] = useState('');
  const [editedText, setEditedText] = useState(explanation?.text ?? '');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [editing, setEditing] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const awaitingDraft = useRef(false);
  // An open editor or reason must never carry over to another document's or language's draft.
  const explanationId = explanation?.explanation_id;
  const explanationLanguage = explanation?.language;
  useEffect(() => {
    setEditing(false);
    setRejectReason('');
  }, [explanationId, explanationLanguage]);
  const trimmedEdit = editedText.trim();
  const editTooLong = trimmedEdit.length > MAX_EXPLANATION_TEXT_LENGTH;
  const editChanged = trimmedEdit !== (explanation?.text ?? '').trim();
  const canSaveEdit = trimmedEdit.length > 0 && !editTooLong && editChanged;
  useEffect(() => {
    if (!awaitingDraft.current) return;
    if (noSources) {
      setAnnouncement(t('explainer.noSources'));
      awaitingDraft.current = false;
    } else if (explanation) {
      setAnnouncement(t('announcements.draftGenerated'));
      awaitingDraft.current = false;
    }
  }, [explanation, noSources, t]);
  if (audience === 'patient' && (!explanation || !isPatientVisible(explanation))) return null;
  const handleDecision = async (decision: 'approve' | 'reject' | 'edit', reason: string | null) => {
    try {
      if (decision === 'edit') {
        await onDecide(decision, reason, trimmedEdit);
        setEditing(false);
      } else {
        await onDecide(decision, reason);
      }
      setAnnouncement(t(decision === 'approve' ? 'announcements.approved' : decision === 'edit' ? 'announcements.edited' : 'announcements.rejected'));
    } catch {
      setAnnouncement(t('explainer.decisionFailed'));
    }
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  const handleGenerate = () => {
    awaitingDraft.current = true;
    setAnnouncement('');
    onGenerate();
    requestAnimationFrame(() => headingRef.current?.focus());
  };
  return <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5" aria-labelledby="explanation-draft-heading">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h2 ref={headingRef} tabIndex={-1} id="explanation-draft-heading" className="font-bold focus:outline-none">{t('explainer.draftTitle')}</h2>
      {explanation && <ApprovalStatusBadge status={explanation.review_status} />}
    </header>
    {!explanation ? <>
      <p className="text-sm text-[var(--text-secondary)]">{t('explainer.noDraft')}</p>
      {noSources ? <p role="alert" className="rounded-lg border border-amber-500/40 p-3 text-sm">{t('explainer.noSources')}</p> : null}
      <Button onClick={handleGenerate} isLoading={generating}>{t('explainer.generate')}</Button>
    </> : <>
      {explanation.review_status !== 'approved' && <p className="rounded-lg border border-amber-500/40 p-3 text-sm font-semibold">{t('explainer.pendingApproval')}</p>}
      <p className="whitespace-pre-wrap text-sm leading-7">{explanation.text}</p>
      {editing && explanation.review_status === 'pending' && <div className="space-y-2">
        <label htmlFor="explanation-edit" className="block text-sm font-semibold">{t('explainer.editLabel')}</label>
        <textarea id="explanation-edit" rows={8} lang={explanation.language} dir={explanation.language === 'ar' ? 'rtl' : 'ltr'} value={editedText} onChange={(event) => setEditedText(event.target.value)} aria-describedby="explanation-edit-help" aria-invalid={editTooLong || trimmedEdit.length === 0} className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] p-3 text-sm" />
        <p id="explanation-edit-help" className="text-xs text-[var(--text-secondary)]">{t('explainer.editHelp', { used: trimmedEdit.length, max: MAX_EXPLANATION_TEXT_LENGTH })}</p>
        <Button size="sm" onClick={() => void handleDecision('edit', null)} isLoading={deciding} disabled={!canSaveEdit}>{t('explainer.saveEdit')}</Button>
      </div>}
      <SourceCitations sources={explanation.sources} />
      {explanation.review_status === 'pending' && <div className="space-y-3 border-t border-[var(--border-default)] pt-4">
        <div className="flex flex-wrap gap-2">
          <Button size="sm" onClick={() => void handleDecision('approve', null)} isLoading={deciding} disabled={editing && editChanged}>{t('explainer.approve')}</Button>
          <Button size="sm" variant="outline" onClick={() => { setEditedText(explanation.text); setEditing((current) => !current); }}>{t('explainer.edit')}</Button>
          <Button size="sm" variant="danger" onClick={() => void handleDecision('reject', rejectReason)} isLoading={deciding} disabled={!rejectReason.trim()}>{t('explainer.reject')}</Button>
        </div>
        <label htmlFor="explanation-reject-reason" className="block text-xs font-semibold">{t('explainer.rejectReason')}</label>
        <textarea id="explanation-reject-reason" rows={2} value={rejectReason} onChange={(event) => setRejectReason(event.target.value)} className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] p-3 text-sm" />
      </div>}
      {explanation.reviewed_by && explanation.reviewed_at && <p className="text-xs text-[var(--text-secondary)]">{t('explainer.reviewedBy', { reviewer: explanation.reviewed_by, timestamp: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(explanation.reviewed_at)) })}</p>}
    </>}
    <p role="status" aria-live="polite" aria-atomic="true" className="text-xs text-[var(--text-secondary)]">{generating ? t('explainer.generating') : deciding ? t('explainer.deciding') : announcement}</p>
    <p className="border-t border-[var(--border-default)] pt-3 text-xs leading-5 text-[var(--text-secondary)]">{shared('messages.decisionSupportOnly')}</p>
  </section>;
};
