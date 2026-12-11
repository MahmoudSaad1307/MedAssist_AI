import React, { useEffect, useState } from 'react';
import { CheckSquare, Check, X, Edit3, Loader2 } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ReviewQueueItem } from '@/features/clinic/mocks/clinic.data';

const NOTE_FIELDS = [
  { key: 'complaint', en: 'Complaint', ar: 'الشكوى' },
  { key: 'history', en: 'History', ar: 'التاريخ المرضي' },
  { key: 'vitals', en: 'Vitals', ar: 'العلامات الحيوية' },
  { key: 'assessment', en: 'Assessment', ar: 'التقييم' },
  { key: 'plan', en: 'Plan', ar: 'الخطة' },
] as const;

const UnifiedReviewQueuePage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'pending' | 'all'>('pending');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState('');
  const [noteEdits, setNoteEdits] = useState<Partial<Record<typeof NOTE_FIELDS[number]['key'], string>>>({});
  const [rejectReason, setRejectReason] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    clinicApi
      .getReviewQueue(filter === 'pending' ? 'pending' : undefined)
      .then(setItems)
      .catch((err) => setErrorMsg(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [filter]);

  const handleDecision = async (
    itemId: string,
    decision: 'approve' | 'edit' | 'reject',
    edits?: { text?: string; fields?: Record<string, string> }
  ) => {
    if (decision === 'reject' && !(rejectReason[itemId] ?? '').trim()) return;
    setBusyId(itemId);
    setErrorMsg(null);
    try {
      const updated = await clinicApi.decideReviewItem(
        itemId,
        decision,
        edits?.text,
        decision === 'reject' ? rejectReason[itemId] : undefined,
        edits?.fields
      );
      setItems((prev) =>
        filter === 'pending' ? prev.filter((i) => i.item_id !== itemId) : prev.map((i) => (i.item_id === itemId ? updated : i))
      );
      setEditingId(null);
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <CheckSquare className="h-6 w-6 text-teal-600" />
            <span>{isAr ? 'مركز الاعتماد والمراجعة الطبية الموحد' : 'Unified Clinical Review Queue'}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {isAr
              ? 'لا يظهر أي ملخص أو شرح تحليل أو ملاحظة سريرية للمريض قبل اعتماد الطبيب هنا.'
              : 'No AI draft reaches a patient or clinical record until approved here.'}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              filter === 'pending' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'
            }`}
          >
            {isAr ? 'بانتظار المراجعة' : 'Pending'}
          </button>
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`rounded-xl px-3.5 py-2 text-xs font-bold ${
              filter === 'all' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'
            }`}
          >
            {isAr ? 'الكل' : 'All'}
          </button>
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-36 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
          <div className="h-36 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-10 text-center text-sm text-[var(--text-secondary)]">
          {isAr ? 'لا توجد مسودات معلقة للمراجعة حالياً.' : 'No items pending review.'}
        </div>
      ) : (
        <div className="space-y-4">
          {items.map((item) => (
            <article key={item.item_id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="rounded-md bg-teal-500/10 px-2 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                    {item.source_label_ar}
                  </span>
                  <h2 className="text-base font-bold mt-1">{item.title_ar}</h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isAr ? 'المريض:' : 'Patient:'} {item.patient_name}
                  </p>
                </div>
                <span
                  className={`rounded-full px-3 py-1 text-xs font-bold ${
                    item.review_status === 'approved'
                      ? 'bg-emerald-500/15 text-emerald-700'
                      : item.review_status === 'rejected'
                      ? 'bg-red-500/15 text-red-700'
                      : 'bg-amber-500/15 text-amber-800 dark:text-amber-200'
                  }`}
                >
                  {item.review_status === 'approved'
                    ? isAr
                      ? 'معتمد'
                      : 'Approved'
                    : item.review_status === 'rejected'
                    ? isAr
                      ? 'مرفوض'
                      : 'Rejected'
                    : isAr
                    ? 'بانتظار الاعتماد'
                    : 'Pending'}
                </span>
              </div>

              {editingId === item.item_id && item.entity_type !== 'clinical_note' ? (
                <textarea
                  rows={3}
                  aria-label={isAr ? 'نص المسودة المعدّل' : 'Edited draft text'}
                  value={editText}
                  onChange={(e) => setEditText(e.target.value)}
                  className="w-full rounded-xl border border-teal-500 bg-[var(--surface-page)] p-3 text-sm"
                />
              ) : (
                <p className="whitespace-pre-line rounded-xl bg-[var(--surface-subtle)] p-4 text-sm text-[var(--text-primary)] leading-relaxed">
                  {item.preview_ar}
                </p>
              )}
              {editingId === item.item_id && item.entity_type === 'clinical_note' && (
                <fieldset className="space-y-2">
                  <legend className="text-sm">{isAr ? 'املأ الحقول التي تريد تعديلها' : 'Fill in the fields you want to change'}</legend>
                  {NOTE_FIELDS.map(({ key, ar, en }) => (
                    <label key={key} className="block text-sm">
                      {isAr ? ar : en}
                      <textarea
                        rows={2}
                        value={noteEdits[key] ?? ''}
                        onChange={(event) => {
                          const value = event.target.value;
                          setNoteEdits((prev) => ({ ...prev, [key]: value }));
                        }}
                        className="block w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] p-2"
                      />
                    </label>
                  ))}
                </fieldset>
              )}

              {item.review_status === 'pending' && item.draft_available === false && (
                <p className="text-sm text-[var(--text-muted)]">
                  {isAr ? 'المسودة غير متاحة للمراجعة.' : 'The draft is unavailable for review.'}
                </p>
              )}

              {item.review_status === 'pending' && item.draft_available !== false && (
                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  {editingId === item.item_id ? (
                    <button
                      type="button"
                      disabled={busyId === item.item_id}
                      onClick={() => {
                        const edits = item.entity_type === 'clinical_note'
                          ? { fields: Object.fromEntries(Object.entries(noteEdits).filter(([, text]) => text.trim())) }
                          : { text: editText };
                        void handleDecision(item.item_id, 'edit', edits);
                      }}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{isAr ? 'حفظ واعتماد' : 'Save & Approve'}</span>
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={busyId === item.item_id}
                        onClick={() => handleDecision(item.item_id, 'approve')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-emerald-600 px-4 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                      >
                        {busyId === item.item_id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
                        <span>{isAr ? 'اعتماد' : 'Approve'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(item.item_id);
                          setEditText(item.preview_ar);
                          setNoteEdits({});
                        }}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3.5 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        <span>{isAr ? 'تعديل' : 'Edit'}</span>
                      </button>
                      <input
                        value={rejectReason[item.item_id] ?? ''}
                        onChange={(e) => setRejectReason((prev) => ({ ...prev, [item.item_id]: e.target.value }))}
                        placeholder={isAr ? 'سبب الرفض (إلزامي)...' : 'Rejection reason...'}
                        className="h-9 rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-xs"
                      />
                      <button
                        type="button"
                        onClick={() => handleDecision(item.item_id, 'reject')}
                        disabled={!(rejectReason[item.item_id] ?? '').trim()}
                        className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-red-600 px-3.5 text-xs font-bold text-white disabled:opacity-40"
                      >
                        <X className="h-3.5 w-3.5" />
                        <span>{isAr ? 'رفض' : 'Reject'}</span>
                      </button>
                    </>
                  )}
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
};

export default UnifiedReviewQueuePage;
