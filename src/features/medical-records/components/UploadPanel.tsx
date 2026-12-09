import { useEffect, useId, useRef, useState } from 'react';
import { FileText, UploadCloud, X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/shared/ui/Button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/Select';
import { useUploadDocument } from '../api/medical-records.queries';
import { useActivePatientId } from '../api/use-active-patient-id';
import type { MedicalDocumentCategory } from '../models/medical-records';
import { validateMedicalDocument } from '../models/medical-document-validation';

interface UploadPanelProps {
  onUploaded?: (documentId: string) => void;
  /** Patient the document belongs to. Defaults to the synthetic demo patient (mock mode). */
  patientId?: string;
}

export function UploadPanel({ onUploaded, patientId }: UploadPanelProps) {
  const activePatientId = useActivePatientId();
  const resolvedPatientId = patientId ?? activePatientId;
  const { t } = useTranslation('medicalRecordsDocs');
  const { t: tShared } = useTranslation('medicalRecords');
  const inputId = useId();
  const categoryId = useId();
  const headingId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const chooseFileButtonRef = useRef<HTMLButtonElement>(null);
  const cancelUploadButtonRef = useRef<HTMLButtonElement>(null);
  const cancelFocusedRef = useRef(false);
  const submitButtonRef = useRef<HTMLButtonElement>(null);
  // Where focus goes once the upload is idle again: the file picker after a success (file cleared),
  // the submit button after a cancel (file still selected, so the picker is not shown).
  const restoreFocusRef = useRef<'choose' | 'submit' | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [category, setCategory] = useState<MedicalDocumentCategory>('laboratory');
  const [validationError, setValidationError] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const upload = useUploadDocument();
  const isBusy = upload.isPending;
  // Move focus to "Cancel upload" once per upload, as soon as it is rendered (progress may arrive after the upload starts).
  useEffect(() => {
    if (!isBusy) {
      cancelFocusedRef.current = false;
      return;
    }
    if (!cancelFocusedRef.current && upload.progress !== null && cancelUploadButtonRef.current) {
      cancelFocusedRef.current = true;
      cancelUploadButtonRef.current.focus();
    }
  }, [isBusy, upload.progress]);

  useEffect(() => {
    if (!isBusy && restoreFocusRef.current) {
      const target = restoreFocusRef.current === 'choose' ? chooseFileButtonRef.current : submitButtonRef.current;
      if (target && !target.disabled) {
        restoreFocusRef.current = null;
        target.focus();
      }
    }
  }, [isBusy, file, announcement]);

  const selectFile = (candidate: File | undefined) => {
    if (!candidate) return;
    const issue = validateMedicalDocument(candidate);
    if (issue) {
      setFile(null);
      setValidationError(t(`upload.errors.${issue}`));
      setAnnouncement(t(`upload.errors.${issue}`));
      if (inputRef.current) inputRef.current.value = '';
      return;
    }
    setValidationError(null);
    setAnnouncement(t('upload.fileSelected', { fileName: candidate.name }));
    setFile(candidate);
  };

  const submit = () => {
    if (!file || isBusy) return;
    restoreFocusRef.current = null;
    setValidationError(null);
    setAnnouncement(t('upload.started'));
    upload.mutate(
      { file, patient_id: resolvedPatientId, category },
      {
        onSuccess: (document) => {
          setAnnouncement(t('upload.complete'));
          setFile(null);
          if (inputRef.current) inputRef.current.value = '';
          onUploaded?.(document.document_id);
          restoreFocusRef.current = 'choose';
        },
        onError: (error) => {
          if (error instanceof DOMException && error.name === 'AbortError') {
            setAnnouncement(t('upload.cancelled'));
            restoreFocusRef.current = 'submit';
          } else {
            setAnnouncement(t('upload.failed'));
          }
        },
      }
    );
  };

  const clearFile = () => {
    setFile(null);
    setValidationError(null);
    if (inputRef.current) inputRef.current.value = '';
  };

  return (
    <section className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5" aria-labelledby={headingId}>
      <div className="flex items-center gap-3">
        <span className="rounded-xl bg-teal-500/10 p-2.5 text-teal-700 dark:text-teal-300" aria-hidden="true"><UploadCloud className="h-5 w-5" /></span>
        <div>
          <h2 id={headingId} className="font-bold text-[var(--text-primary)]">{t('upload.title')}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{t('upload.help')}</p>
        </div>
      </div>

      <input
        ref={inputRef}
        id={inputId}
        type="file"
        accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
        tabIndex={-1}
        aria-hidden="true"
        className="sr-only"
        onChange={(event) => selectFile(event.currentTarget.files?.[0])}
      />

      {!file ? (
        <div
          className="rounded-xl border-2 border-dashed border-[var(--border-default)] p-6 text-center"
          onDragOver={(event) => event.preventDefault()}
          onDrop={(event) => { event.preventDefault(); selectFile(event.dataTransfer.files[0]); }}
        >
          <FileText className="mx-auto mb-2 h-8 w-8 text-[var(--text-secondary)]" aria-hidden="true" />
          <p className="mb-3 text-sm text-[var(--text-secondary)]">{t('upload.dropPrompt')}</p>
          <Button ref={chooseFileButtonRef} type="button" variant="outline" onClick={() => inputRef.current?.click()} disabled={isBusy} aria-controls={inputId}>
            {t('upload.chooseFile')}
          </Button>
        </div>
      ) : (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border-default)] p-3">
          <div className="flex min-w-0 items-center gap-2">
            <FileText className="h-5 w-5 shrink-0 text-teal-700 dark:text-teal-300" aria-hidden="true" />
            <span className="truncate text-sm font-semibold text-[var(--text-primary)]">{file.name}</span>
          </div>
          <Button type="button" variant="ghost" size="sm" onClick={clearFile} disabled={isBusy} aria-label={t('upload.removeFile')}><X className="h-4 w-4" /></Button>
        </div>
      )}

      {validationError && <p role="alert" className="text-sm text-rose-700 dark:text-rose-300">{validationError}</p>}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
        <div className="space-y-1.5">
          <label htmlFor={categoryId} className="block text-xs font-semibold text-[var(--text-primary)]">{t('upload.category')}</label>
          <Select value={category} onValueChange={(value) => setCategory(value as MedicalDocumentCategory)} disabled={isBusy}>
            <SelectTrigger id={categoryId} aria-label={t('upload.category')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {(['laboratory', 'imaging', 'medication', 'clinical_history'] as const).map((value) => <SelectItem key={value} value={value}>{tShared(`categories.${value}`)}</SelectItem>)}
            </SelectContent>
          </Select>
          <p className="text-xs text-[var(--text-secondary)]">{t('upload.categoryNote')}</p>
        </div>
        <Button ref={submitButtonRef} type="button" onClick={submit} disabled={!file || isBusy} leftIcon={<UploadCloud className="h-4 w-4" />}>{t('upload.submit')}</Button>
      </div>

      {isBusy && upload.progress !== null && (
        <div className="space-y-2" aria-live="off">
          <div className="flex justify-between text-xs text-[var(--text-secondary)]">
            <span>{t('upload.progress')}</span><span>{Math.round(upload.progress)}%</span>
          </div>
          <div role="progressbar" aria-label={t('upload.progress')} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(upload.progress)} className="h-2 overflow-hidden rounded-full bg-[var(--surface-subtle)]">
            <div className="h-full rounded-full bg-teal-600 transition-[width]" style={{ width: `${Math.max(0, Math.min(100, upload.progress))}%` }} />
          </div>
          <Button ref={cancelUploadButtonRef} type="button" variant="outline" size="sm" onClick={() => upload.cancel()}>{t('upload.cancel')}</Button>
        </div>
      )}

      {upload.isError && !(upload.error instanceof DOMException && upload.error.name === 'AbortError') && (
        <div className="flex flex-wrap items-center gap-3" role="alert">
          <p className="text-sm text-rose-700 dark:text-rose-300">{t('upload.failed')}</p>
          <Button type="button" variant="outline" size="sm" onClick={submit} disabled={!file || isBusy}>{t('upload.retry')}</Button>
        </div>
      )}
      <p role="status" aria-live="polite" aria-atomic="true" className="min-h-5 text-sm text-[var(--text-secondary)]">{isBusy && upload.progress !== null ? t('upload.progressAnnouncement', { progress: Math.round(upload.progress) }) : announcement}</p>
    </section>
  );
}
