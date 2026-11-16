import React, { useState } from 'react';
import {
  Sparkles,
  CheckCircle2,
  Clock,
  XCircle,
  ShieldCheck,
  Edit3,
} from 'lucide-react';
import type { PatientSummary, RecordLanguage } from '../models/patient';
import type { UserRole } from '@/core/auth/auth-stub';
import { useDevStore } from '@/dev/dev-store';

interface PatientSummaryPanelProps {
  summary: PatientSummary | null;
  language: RecordLanguage;
  role: UserRole;
  isGenerating: boolean;
  isApproving: boolean;
  onGenerate: () => void;
  onDecision: (
    decision: 'approve' | 'edit' | 'reject',
    editedSummary?: string,
    rejectReason?: string
  ) => void;
}

export const PatientSummaryPanel: React.FC<PatientSummaryPanelProps> = ({
  summary,
  language,
  role,
  isGenerating,
  isApproving,
  onGenerate,
  onDecision,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [editedText, setEditedText] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [showRejectBox, setShowRejectBox] = useState(false);

  const { setRole } = useDevStore();
  const isDoctorOrAdmin = role === 'doctor' || role === 'admin';
  const isPatient = role === 'patient';
  const isAr = language === 'ar';

  // Rule 9: Anything patient-facing stays a draft until a doctor approves it
  if (isPatient && (!summary || summary.approval_status !== 'approved')) {
    return (
      <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-6 text-start space-y-3" role="status">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 text-amber-800 dark:text-amber-300 font-bold text-sm">
            <Clock className="h-5 w-5 shrink-0" aria-hidden="true" />
            <span>
              {isAr
                ? 'ملخص السجل الطبي قيد مراجعة الطبيب'
                : 'Medical Record Summary Pending Doctor Review'}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setRole('doctor')}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 focus-ring"
          >
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
            <span>
              {isAr
                ? 'التبديل إلى دور الطبيب للمراجعة والاعتماد (S4)'
                : 'Switch to Doctor Role to Review & Approve (S4)'}
            </span>
          </button>
        </div>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
          {isAr
            ? 'حفاظاً على سلامتك الطبية، لا يتم عرض أو قراءة أي ملخصات مولدة بالذكاء الاصطناعي للمريض إلا بعد مراجعتها واعتمادها رسمياً من الطبيب المعالج.'
            : 'For your clinical safety, AI-generated plain-language summaries remain in draft status and are never shown or voiced to patients until reviewed and approved by a physician.'}
        </p>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 sm:p-6 shadow-xs space-y-5 text-start">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-subtle)] pb-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <h3 className="text-base font-bold text-[var(--text-primary)]">
              {isAr ? 'ملخص ملف المريض باللغة المبسطة' : 'Plain-Language Patient Record Summary'}
            </h3>
          </div>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'دعم القرار السريري فقط — بدون تشخيص أو تعديل وصفات طبية'
              : 'Decision support only — no new diagnoses or prescription changes'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {summary && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${
                summary.approval_status === 'approved'
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : summary.approval_status === 'rejected'
                  ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                  : 'bg-amber-500/15 text-amber-800 dark:text-amber-300'
              }`}
            >
              {summary.approval_status === 'approved' ? (
                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : summary.approval_status === 'rejected' ? (
                <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="capitalize">{summary.approval_status}</span>
            </span>
          )}

          {isDoctorOrAdmin && (
            <button
              type="button"
              onClick={onGenerate}
              disabled={isGenerating}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50 transition"
            >
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {isGenerating
                  ? isAr
                    ? 'جاري التلخيص...'
                    : 'Summarizing...'
                  : isAr
                  ? 'توليد مسودة ملخص جديدة'
                  : 'Generate New Draft Summary'}
              </span>
            </button>
          )}
        </div>
      </div>

      {!summary ? (
        <div className="py-8 text-center space-y-2">
          <p className="text-sm font-medium text-[var(--text-secondary)]">
            {isAr
              ? 'لا يوجد ملخص لهذه اللغة حتى الآن. اضغط على الزر أعلاه لتوليد مسودة.'
              : 'No summary generated for this language yet. Click the button above to create a draft.'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {isEditing ? (
            <div className="space-y-3">
              <label htmlFor="edit-summary-textarea" className="block text-xs font-bold text-[var(--text-primary)]">
                {isAr ? 'تعديل نص الملخص قبل الاعتماد:' : 'Edit summary text before approval:'}
              </label>
              <textarea
                id="edit-summary-textarea"
                rows={4}
                value={editedText}
                onChange={(e) => setEditedText(e.target.value)}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-3 text-sm text-[var(--text-primary)] focus-ring"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={isApproving || !editedText.trim()}
                  onClick={() => {
                    onDecision('edit', editedText.trim());
                    setIsEditing(false);
                  }}
                  className="rounded-lg bg-emerald-600 px-4 py-2 text-xs font-semibold text-white hover:bg-emerald-500 focus-ring"
                >
                  {isAr ? 'حفظ التعديل واعتماد' : 'Save Edit & Approve'}
                </button>
                <button
                  type="button"
                  onClick={() => setIsEditing(false)}
                  className="rounded-lg border border-[var(--border-default)] px-3 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
                >
                  {isAr ? 'إلغاء' : 'Cancel'}
                </button>
              </div>
            </div>
          ) : (
            <p className="text-sm text-[var(--text-primary)] leading-relaxed bg-[var(--surface-subtle)]/60 p-4 rounded-xl border border-[var(--border-subtle)]">
              {summary.summary}
            </p>
          )}

          {/* Structured Sections */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {summary.sections.map((sec, idx) => (
              <div
                key={`${sec.heading}-${idx}`}
                className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/40 p-3.5 space-y-1"
              >
                <h4 className="text-xs font-bold text-teal-700 dark:text-teal-300">
                  {sec.heading}
                </h4>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {sec.text}
                </p>
              </div>
            ))}
          </div>

          {/* Audit Metadata */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-[11px] font-mono text-[var(--text-muted)]">
            <span>
              ID: {summary.summary_id} • Model: {summary.model} ({summary.prompt_version})
            </span>
            {summary.reviewed_by && (
              <span>
                Reviewed by {summary.reviewed_by} at {summary.reviewed_at}
              </span>
            )}
          </div>

          {/* Doctor Review Gate Bar (S4) */}
          {isDoctorOrAdmin && summary.approval_status === 'draft' && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 space-y-3">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-amber-900 dark:text-amber-200">
                  <ShieldCheck className="h-4 w-4" aria-hidden="true" />
                  <span>
                    {isAr
                      ? 'بوابة اعتماد الطبيب (مطلوب قبل إتاحة القراءة الصوتية للمريض)'
                      : 'Doctor Approval Gate (Required before patient Read-Aloud access)'}
                  </span>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={isApproving}
                    onClick={() => onDecision('approve')}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 focus-ring disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isAr ? 'اعتماد الملخص' : 'Approve Summary'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isApproving}
                    onClick={() => {
                      setEditedText(summary.summary);
                      setIsEditing(true);
                    }}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
                  >
                    <Edit3 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isAr ? 'تعديل واعتماد' : 'Edit & Approve'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isApproving}
                    onClick={() => setShowRejectBox((prev) => !prev)}
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 focus-ring"
                  >
                    <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isAr ? 'رفض' : 'Reject'}</span>
                  </button>
                </div>
              </div>

              {showRejectBox && (
                <div className="flex items-center gap-2 pt-2">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder={isAr ? 'سبب الرفض السريري...' : 'Reason for clinical rejection...'}
                    aria-label="Reason for clinical rejection"
                    className="flex-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus-ring"
                  />
                  <button
                    type="button"
                    disabled={!rejectReason.trim() || isApproving}
                    onClick={() => {
                      onDecision('reject', undefined, rejectReason.trim());
                      setShowRejectBox(false);
                      setRejectReason('');
                    }}
                    className="rounded-lg bg-rose-700 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-600 disabled:opacity-40"
                  >
                    {isAr ? 'تأكيد الرفض' : 'Confirm Reject'}
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};

