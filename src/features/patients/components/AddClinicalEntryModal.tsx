import React, { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Activity, Pill, CalendarClock, X } from 'lucide-react';
import {
  addHistorySchema,
  addMedicationSchema,
  addVisitSchema,
  type AddHistoryFormValues,
  type AddMedicationFormValues,
  type AddVisitFormValues,
} from '../models/patient.schemas';
import type {
  AddHistoryRequest,
  AddMedicationRequest,
  AddVisitRequest,
  MedicalHistoryItem,
  MedicationItem,
  VisitItem,
  RecordLanguage,
} from '../models/patient';

export type ClinicalEntryKind = 'history' | 'medication' | 'visit';

interface AddClinicalEntryModalProps {
  kind: ClinicalEntryKind | null;
  patientId: string;
  language: RecordLanguage;
  initialHistory?: MedicalHistoryItem | null;
  initialMedication?: MedicationItem | null;
  initialVisit?: VisitItem | null;
  isDoctorMissingId?: boolean;
  doctors?: Array<{ doctor_id: string; full_name: string; full_name_en: string }>;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onAddHistory: (req: AddHistoryRequest) => Promise<unknown>;
  onAddMedication: (req: AddMedicationRequest) => Promise<unknown>;
  onAddVisit: (req: AddVisitRequest) => Promise<unknown>;
}

const TITLES: Record<ClinicalEntryKind, { addAr: string; addEn: string; editAr: string; editEn: string }> = {
  history: {
    addAr: 'إضافة حالة طبية للسجل',
    addEn: 'Add Medical Condition',
    editAr: 'تعديل الحالة الطبية',
    editEn: 'Edit Medical Condition',
  },
  medication: {
    addAr: 'إضافة دواء موصوف',
    addEn: 'Add Active Medication',
    editAr: 'تعديل الدواء الموصوف',
    editEn: 'Edit Active Medication',
  },
  visit: {
    addAr: 'تسجيل زيارة عيادة',
    addEn: 'Record Clinic Visit',
    editAr: 'تعديل ملاحظات الزيارة',
    editEn: 'Edit Clinic Visit',
  },
};

export const AddClinicalEntryModal: React.FC<AddClinicalEntryModalProps> = ({
  kind,
  patientId,
  language,
  initialHistory,
  initialMedication,
  initialVisit,
  isDoctorMissingId = false,
  doctors = [],
  isSubmitting,
  errorMessage,
  onClose,
  onAddHistory,
  onAddMedication,
  onAddVisit,
}) => {
  const isAr = language === 'ar';
  const [selectedDoctorId, setSelectedDoctorId] = useState('');
  const effectiveDoctorId = selectedDoctorId || doctors[0]?.doctor_id || '';
  const isEditing = Boolean(initialHistory || initialMedication || initialVisit);

  const historyForm = useForm<AddHistoryFormValues>({
    resolver: zodResolver(addHistorySchema),
    defaultValues: { condition: '', diagnosed_on: '', status: 'active', notes: '' },
  });
  const medForm = useForm<AddMedicationFormValues>({
    resolver: zodResolver(addMedicationSchema),
    defaultValues: { name: '', dose: '', frequency: '', since: '', instructions: '' },
  });
  const visitForm = useForm<AddVisitFormValues>({
    resolver: zodResolver(addVisitSchema),
    defaultValues: { reason: '', summary_text: '' },
  });

  useEffect(() => {
    if (kind === 'history') {
      historyForm.reset({
        condition: initialHistory?.condition ?? '',
        diagnosed_on: initialHistory?.diagnosed_on ?? '',
        status: initialHistory?.status ?? 'active',
        notes: initialHistory?.notes ?? '',
      });
    } else if (kind === 'medication') {
      medForm.reset({
        name: initialMedication?.name ?? '',
        dose: initialMedication?.dose ?? '',
        frequency: initialMedication?.frequency ?? '',
        since: initialMedication?.since ?? '',
        instructions: initialMedication?.instructions ?? '',
      });
    } else if (kind === 'visit') {
      visitForm.reset({
        reason: initialVisit?.reason ?? '',
        summary_text: initialVisit?.summary_text ?? '',
      });
    }
  }, [kind, initialHistory, initialMedication, initialVisit, historyForm, medForm, visitForm]);

  if (!kind) return null;

  const Icon = kind === 'history' ? Activity : kind === 'medication' ? Pill : CalendarClock;
  const title = isEditing
    ? isAr
      ? TITLES[kind].editAr
      : TITLES[kind].editEn
    : isAr
    ? TITLES[kind].addAr
    : TITLES[kind].addEn;

  const submitHistory = async (values: AddHistoryFormValues) => {
    try {
      await onAddHistory({
        patient_id: patientId,
        condition: values.condition,
        diagnosed_on: values.diagnosed_on || null,
        status: values.status,
        notes: values.notes || null,
      });
      historyForm.reset();
    } catch {
      // Keep input intact on error
    }
  };

  const submitMedication = async (values: AddMedicationFormValues) => {
    try {
      await onAddMedication({
        patient_id: patientId,
        name: values.name,
        dose: values.dose,
        frequency: values.frequency,
        since: values.since || null,
        instructions: values.instructions || null,
      });
      medForm.reset();
    } catch {
      // Keep input intact on error
    }
  };

  const submitVisit = async (values: AddVisitFormValues) => {
    try {
      await onAddVisit({
        patient_id: patientId,
        reason: values.reason,
        summary_text: values.summary_text || null,
        ...(isDoctorMissingId && effectiveDoctorId ? { doctor_id: effectiveDoctorId } : {}),
      });
      visitForm.reset();
    } catch {
      // Keep input intact on error
    }
  };

  const inputClass =
    'w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] focus-ring';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="clinical-entry-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-xl space-y-5 text-start">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <Icon className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <h2 id="clinical-entry-title" className="text-base font-bold text-[var(--text-primary)]">
              {title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق' : 'Close'}
            className="touch-target flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
          >
            {errorMessage}
          </div>
        )}

        {kind === 'history' && (
          <form onSubmit={historyForm.handleSubmit(submitHistory)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="hist-condition" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'اسم الحالة الطبية *' : 'Condition *'}
              </label>
              <input
                id="hist-condition"
                type="text"
                placeholder={isAr ? 'مثال: السكري من النوع الثاني' : 'e.g. Type 2 Diabetes'}
                {...historyForm.register('condition')}
                className={inputClass}
              />
              {historyForm.formState.errors.condition && (
                <p className="mt-1 text-xs text-rose-600">{historyForm.formState.errors.condition.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="hist-status" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'الحالة' : 'Status'}
                </label>
                <select id="hist-status" {...historyForm.register('status')} className={inputClass}>
                  <option value="active">{isAr ? 'نشط (active)' : 'Active'}</option>
                  <option value="managed">{isAr ? 'مستقر (managed)' : 'Managed'}</option>
                  <option value="resolved">{isAr ? 'تم الشفاء (resolved)' : 'Resolved'}</option>
                </select>
              </div>
              <div>
                <label htmlFor="hist-date" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'تاريخ التشخيص' : 'Diagnosed On'}
                </label>
                <input id="hist-date" type="date" {...historyForm.register('diagnosed_on')} className={inputClass} />
              </div>
            </div>

            <div>
              <label htmlFor="hist-notes" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'ملاحظات سريرية' : 'Clinical Notes'}
              </label>
              <textarea
                id="hist-notes"
                rows={3}
                placeholder={isAr ? 'ملاحظات إضافية...' : 'Additional clinical context...'}
                {...historyForm.register('notes')}
                className={inputClass}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || (!isEditing && isDoctorMissingId && !effectiveDoctorId)}
                className="min-h-[40px] rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                {isSubmitting ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الحالة' : 'Save Condition'}
              </button>
            </div>
          </form>
        )}

        {kind === 'medication' && (
          <form onSubmit={medForm.handleSubmit(submitMedication)} className="space-y-4" noValidate>
            <div>
              <label htmlFor="med-name" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'اسم الدواء (بالإنجليزية) *' : 'Medication Name *'}
              </label>
              <input
                id="med-name"
                type="text"
                dir="ltr"
                placeholder="e.g. Metformin HCl"
                {...medForm.register('name')}
                className={`${inputClass} text-start`}
              />
              {medForm.formState.errors.name && (
                <p className="mt-1 text-xs text-rose-600">{medForm.formState.errors.name.message}</p>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label htmlFor="med-dose" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'الجرعة *' : 'Dose *'}
                </label>
                <input
                  id="med-dose"
                  type="text"
                  placeholder="500 mg"
                  {...medForm.register('dose')}
                  className={inputClass}
                />
                {medForm.formState.errors.dose && (
                  <p className="mt-1 text-xs text-rose-600">{medForm.formState.errors.dose.message}</p>
                )}
              </div>
              <div>
                <label htmlFor="med-freq" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'التكرار *' : 'Frequency *'}
                </label>
                <input
                  id="med-freq"
                  type="text"
                  placeholder={isAr ? 'مرتين يومياً' : 'Twice daily'}
                  {...medForm.register('frequency')}
                  className={inputClass}
                />
                {medForm.formState.errors.frequency && (
                  <p className="mt-1 text-xs text-rose-600">{medForm.formState.errors.frequency.message}</p>
                )}
              </div>
              <div>
                <label htmlFor="med-since" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'تاريخ البدء' : 'Since'}
                </label>
                <input id="med-since" type="date" {...medForm.register('since')} className={inputClass} />
              </div>
            </div>

            <div>
              <label htmlFor="med-inst" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'تعليمات الاستخدام' : 'Instructions'}
              </label>
              <textarea
                id="med-inst"
                rows={2}
                placeholder={isAr ? 'يؤخذ بعد الأكل...' : 'Take with meals...'}
                {...medForm.register('instructions')}
                className={inputClass}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || (!isEditing && isDoctorMissingId && !effectiveDoctorId)}
                className="min-h-[40px] rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                {isSubmitting ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الدواء' : 'Save Medication'}
              </button>
            </div>
          </form>
        )}

        {kind === 'visit' && (
          <form onSubmit={visitForm.handleSubmit(submitVisit)} className="space-y-4" noValidate>
            {isDoctorMissingId && !isEditing && doctors.length > 0 && (
              <div>
                <label htmlFor="visit-doc" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                  {isAr ? 'الطبيب المعالج *' : 'Attending Doctor *'}
                </label>
                <select
                  id="visit-doc"
                  value={effectiveDoctorId}
                  onChange={(e) => setSelectedDoctorId(e.target.value)}
                  className={inputClass}
                >
                  {doctors.map((d) => (
                    <option key={d.doctor_id} value={d.doctor_id}>
                      {isAr ? d.full_name : d.full_name_en} ({d.doctor_id})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div>
              <label htmlFor="visit-reason" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'سبب الزيارة *' : 'Visit Reason *'}
              </label>
              <input
                id="visit-reason"
                type="text"
                placeholder={isAr ? 'مثال: متابعة ضغط الدم والسكري' : 'e.g. Diabetes & BP follow-up'}
                {...visitForm.register('reason')}
                className={inputClass}
              />
              {visitForm.formState.errors.reason && (
                <p className="mt-1 text-xs text-rose-600">{visitForm.formState.errors.reason.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="visit-notes" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'ملخص الفحص والملاحظات' : 'Visit Notes / Findings'}
              </label>
              <textarea
                id="visit-notes"
                rows={3}
                placeholder={isAr ? 'الضغط 130/80، السكر مستقر...' : 'BP 130/80, fasting glucose stable...'}
                {...visitForm.register('summary_text')}
                className={inputClass}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[40px] rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
              >
                {isAr ? 'إلغاء' : 'Cancel'}
              </button>
              <button
                type="submit"
                disabled={isSubmitting || (!isEditing && isDoctorMissingId && !effectiveDoctorId)}
                className="min-h-[40px] rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                {isSubmitting ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ الزيارة' : 'Save Visit'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
