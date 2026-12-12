import React, { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import {
  ArrowLeft,
  Activity,
  Pill,
  FileText,
  Volume2,
  Lock,
  Sparkles,
  CalendarClock,
  AlertCircle,
  Plus,
  Pencil,
  Trash2,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import {
  usePatientDetail,
  useSummarizePatient,
  useApprovePatientSummary,
  useReadAloudRecord,
  useAddMedicalHistory,
  useUpdateMedicalHistory,
  useDeleteMedicalHistory,
  useAddMedication,
  useUpdateMedication,
  useDeleteMedication,
  useAddVisit,
  useUpdateVisit,
  useDeleteVisit,
} from '../api/patients.queries';
import { PatientSummaryPanel } from '../components/PatientSummaryPanel';
import { ReadAloudSectionPlayer } from '../components/ReadAloudSectionPlayer';
import { AddClinicalEntryModal, type ClinicalEntryKind } from '../components/AddClinicalEntryModal';
import type {
  MedicalHistoryItem,
  MedicationItem,
  VisitItem,
  RecordLanguage,
} from '../models/patient';

const PatientDetailPage: React.FC = () => {
  const { patientId } = useParams<{ patientId: string }>();
  const { user } = useAuthStore();
  const role = user?.role ?? 'patient';
  const appLang = usePreferencesStore((state) => state.language);
  const [selectedLang, setSelectedLang] = useState<RecordLanguage>(appLang);
  const [activeTab, setActiveTab] = useState<'overview' | 'readaloud'>('overview');
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [entryModal, setEntryModal] = useState<ClinicalEntryKind | null>(null);
  const [editingHistory, setEditingHistory] = useState<MedicalHistoryItem | null>(null);
  const [editingMedication, setEditingMedication] = useState<MedicationItem | null>(null);
  const [editingVisit, setEditingVisit] = useState<VisitItem | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const canEditClinical = role === 'doctor' || role === 'admin';

  const doctorsQuery = useQuery({
    queryKey: ['clinic', 'doctors', 'patient-detail'] as const,
    queryFn: () => clinicApi.getDoctors(),
    enabled: canEditClinical && !user?.doctor_id,
    staleTime: 5 * 60 * 1000,
  });

  const detailQuery = usePatientDetail(
    { patient_id: patientId ?? '', language: selectedLang },
    Boolean(patientId)
  );

  const summarizeMutation = useSummarizePatient();
  const approveMutation = useApprovePatientSummary();
  const addHistoryMutation = useAddMedicalHistory();
  const updateHistoryMutation = useUpdateMedicalHistory();
  const deleteHistoryMutation = useDeleteMedicalHistory();
  const addMedicationMutation = useAddMedication();
  const updateMedicationMutation = useUpdateMedication();
  const deleteMedicationMutation = useDeleteMedication();
  const addVisitMutation = useAddVisit();
  const updateVisitMutation = useUpdateVisit();
  const deleteVisitMutation = useDeleteVisit();

  const clearEntryModal = () => {
    setEntryModal(null);
    setEditingHistory(null);
    setEditingMedication(null);
    setEditingVisit(null);
  };

  const resetClinicalMutations = () => {
    addHistoryMutation.reset();
    updateHistoryMutation.reset();
    addMedicationMutation.reset();
    updateMedicationMutation.reset();
    addVisitMutation.reset();
    updateVisitMutation.reset();
  };

  const latestSummary = detailQuery.data?.latest_summary ?? null;
  const isSummaryApproved = latestSummary?.approval_status === 'approved';

  const readAloudQuery = useReadAloudRecord(
    {
      patient_id: patientId ?? '',
      language: selectedLang,
      speed: playbackSpeed,
    },
    Boolean(patientId) && activeTab === 'readaloud' && isSummaryApproved
  );

  const isAr = selectedLang === 'ar';

  const handleGenerateSummary = () => {
    if (!patientId) return;
    summarizeMutation.mutate({
      patient_id: patientId,
      language: selectedLang,
    });
  };

  const handleApprovalDecision = (
    decision: 'approve' | 'edit' | 'reject',
    editedSummary?: string,
    rejectReason?: string
  ) => {
    if (!latestSummary) return;
    approveMutation.mutate({
      entity_type: 'patient_summary',
      entity_id: latestSummary.summary_id,
      decision,
      reviewer_id: user?.doctor_id || user?.user_id || '',
      edited_fields: editedSummary ? { summary: editedSummary } : null,
      reason: rejectReason ?? null,
    });
  };

  return (
    <QueryBoundary query={detailQuery} errorTitle="Could not load patient record">
      {(patient) => (
        <div className="space-y-6 text-start">
          {/* Top Breadcrumb + Language Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Link
              to="/patients"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-ring rounded-lg px-2 py-1"
            >
              <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
              <span>{isAr ? 'العودة إلى قائمة المرضى' : 'Back to Patient Registry'}</span>
            </Link>

            <div className="flex items-center gap-1.5 rounded-xl bg-[var(--surface-card)] p-1 border border-[var(--border-default)]" role="group" aria-label="Record language">
              <button
                type="button"
                onClick={() => setSelectedLang('ar')}
                aria-pressed={selectedLang === 'ar'}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  selectedLang === 'ar'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                العربية (AR)
              </button>
              <button
                type="button"
                onClick={() => setSelectedLang('en')}
                aria-pressed={selectedLang === 'en'}
                className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
                  selectedLang === 'en'
                    ? 'bg-teal-600 text-white'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                English (EN)
              </button>
            </div>
          </div>

          {/* Patient Banner */}
          <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-xs flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <span className="rounded-md bg-teal-500/10 px-2.5 py-0.5 text-xs font-mono font-bold text-teal-700 dark:text-teal-300">
                  {patient.patient_id}
                </span>
                <span className="text-xs text-[var(--text-muted)] uppercase">
                  {patient.gender} • DOB: {patient.date_of_birth}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-[var(--text-primary)]">
                {patient.full_name}
              </h1>
              <p className="text-xs text-[var(--text-secondary)]">
                {patient.phone ?? 'No phone'} • {patient.address ?? 'Synthetic Record'}
              </p>
            </div>

            {/* Section Tabs */}
            <div className="flex items-center gap-2" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'overview'}
                onClick={() => setActiveTab('overview')}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition focus-ring ${
                  activeTab === 'overview'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <FileText className="h-4 w-4" aria-hidden="true" />
                <span>{isAr ? 'الملف الطبي والملخص الذكي' : 'Clinical Record & AI Summary'}</span>
              </button>

              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'readaloud'}
                onClick={() => setActiveTab('readaloud')}
                className={`inline-flex min-h-[42px] items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition focus-ring ${
                  activeTab === 'readaloud'
                    ? 'bg-teal-600 text-white shadow-xs'
                    : 'border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
                }`}
              >
                <Volume2 className="h-4 w-4" aria-hidden="true" />
                <span>{isAr ? 'القراءة الصوتية للسجل (🔊)' : 'Read-Aloud Record (🔊)'}</span>
              </button>
            </div>
          </div>

          {activeTab === 'overview' ? (
            <div className="space-y-6">
              {(summarizeMutation.error || approveMutation.error) && (
                <div
                  role="alert"
                  className="flex items-center gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs font-medium text-rose-700 dark:text-rose-300"
                >
                  <AlertCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>
                    {(summarizeMutation.error instanceof Error && summarizeMutation.error.message) ||
                      (approveMutation.error instanceof Error && approveMutation.error.message)}
                  </span>
                </div>
              )}

              {/* AI Summary & Doctor Review Gate */}
              <PatientSummaryPanel
                summary={patient.latest_summary}
                language={selectedLang}
                role={role}
                isGenerating={summarizeMutation.isPending}
                isApproving={approveMutation.isPending}
                onGenerate={handleGenerateSummary}
                onDecision={handleApprovalDecision}
              />

              {/* Clinical Conditions & Medications Grid */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Medical History */}
                <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                    <div className="flex items-center gap-2">
                      <Activity className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      <h2>{isAr ? 'التاريخ المرضي والحالات المزمنة' : 'Medical History & Conditions'}</h2>
                    </div>
                    {canEditClinical && (
                      <button
                        type="button"
                        onClick={() => {
                          resetClinicalMutations();
                          setEditingHistory(null);
                          setEntryModal('history');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:border-teal-500 focus-ring"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isAr ? 'إضافة حالة' : 'Add Condition'}</span>
                      </button>
                    )}
                  </div>

                  {patient.medical_history.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] py-4">
                      {isAr ? 'لا توجد حالات طبية مسجلة.' : 'No recorded medical conditions.'}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {patient.medical_history.map((item, idx) => {
                        const itemKey = `history:${item.id ?? idx}`;
                        const isConfirming = confirmDeleteKey === itemKey;
                        return (
                          <div
                            key={`${item.id ?? item.condition}-${idx}`}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[var(--text-primary)]">
                                {item.condition}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="rounded-md bg-teal-500/10 px-2 py-0.5 text-[11px] font-semibold capitalize text-teal-700 dark:text-teal-300">
                                  {item.status}
                                </span>
                                {canEditClinical && item.id != null && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label={isAr ? `تعديل ${item.condition}` : `Edit ${item.condition}`}
                                      onClick={() => {
                                        resetClinicalMutations();
                                        setEditingHistory(item);
                                        setEntryModal('history');
                                      }}
                                      className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-teal-600 focus-ring"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    {isConfirming ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={deleteHistoryMutation.isPending}
                                          onClick={() => {
                                            void deleteHistoryMutation
                                              .mutateAsync({ patient_id: patient.patient_id, history_id: item.id! })
                                              .then(() => setConfirmDeleteKey(null));
                                          }}
                                          className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500"
                                        >
                                          {isAr ? 'حذف' : 'Delete'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(null)}
                                          className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-card)]"
                                        >
                                          {isAr ? 'إلغاء' : 'Cancel'}
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        aria-label={isAr ? `حذف ${item.condition}` : `Delete ${item.condition}`}
                                        onClick={() => setConfirmDeleteKey(itemKey)}
                                        className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-rose-600 focus-ring"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                            {item.diagnosed_on && (
                              <p className="text-[11px] font-mono text-[var(--text-muted)]">
                                Diagnosed: {item.diagnosed_on}
                              </p>
                            )}
                            {item.notes && (
                              <p className="text-xs text-[var(--text-secondary)]">{item.notes}</p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Medications */}
                <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
                  <div className="flex items-center justify-between gap-2 text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                    <div className="flex items-center gap-2">
                      <Pill className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                      <h2>{isAr ? 'الأدوية الموصوفة حالياً' : 'Active Medications'}</h2>
                    </div>
                    {canEditClinical && (
                      <button
                        type="button"
                        onClick={() => {
                          resetClinicalMutations();
                          setEditingMedication(null);
                          setEntryModal('medication');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:border-teal-500 focus-ring"
                      >
                        <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{isAr ? 'إضافة دواء' : 'Add Medication'}</span>
                      </button>
                    )}
                  </div>

                  {patient.medications.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] py-4">
                      {isAr ? 'لا توجد أدوية موصوفة حالياً.' : 'No active medications recorded.'}
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {patient.medications.map((med, idx) => {
                        const itemKey = `med:${med.id ?? idx}`;
                        const isConfirming = confirmDeleteKey === itemKey;
                        return (
                          <div
                            key={`${med.id ?? med.name}-${idx}`}
                            className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 p-3.5 space-y-1.5"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-sm font-bold text-[var(--text-primary)]">
                                {med.name}
                              </span>
                              <div className="flex items-center gap-1.5">
                                <span className="rounded-md bg-[var(--surface-card)] px-2.5 py-0.5 text-xs font-mono font-semibold text-teal-700 dark:text-teal-300 border border-[var(--border-subtle)]">
                                  {med.dose} • {med.frequency}
                                </span>
                                {canEditClinical && med.id != null && (
                                  <>
                                    <button
                                      type="button"
                                      aria-label={isAr ? `تعديل ${med.name}` : `Edit ${med.name}`}
                                      onClick={() => {
                                        resetClinicalMutations();
                                        setEditingMedication(med);
                                        setEntryModal('medication');
                                      }}
                                      className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-teal-600 focus-ring"
                                    >
                                      <Pencil className="h-3.5 w-3.5" />
                                    </button>
                                    {isConfirming ? (
                                      <div className="flex items-center gap-1">
                                        <button
                                          type="button"
                                          disabled={deleteMedicationMutation.isPending}
                                          onClick={() => {
                                            void deleteMedicationMutation
                                              .mutateAsync({ patient_id: patient.patient_id, medication_id: med.id! })
                                              .then(() => setConfirmDeleteKey(null));
                                          }}
                                          className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500"
                                        >
                                          {isAr ? 'حذف' : 'Delete'}
                                        </button>
                                        <button
                                          type="button"
                                          onClick={() => setConfirmDeleteKey(null)}
                                          className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-card)]"
                                        >
                                          {isAr ? 'إلغاء' : 'Cancel'}
                                        </button>
                                      </div>
                                    ) : (
                                      <button
                                        type="button"
                                        aria-label={isAr ? `حذف ${med.name}` : `Delete ${med.name}`}
                                        onClick={() => setConfirmDeleteKey(itemKey)}
                                        className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-rose-600 focus-ring"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                            {med.instructions && (
                              <p className="text-xs text-[var(--text-secondary)]">
                                {med.instructions}
                              </p>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>

              {/* Recent Visits */}
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
                <div className="flex items-center justify-between gap-2 text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                  <div className="flex items-center gap-2">
                    <CalendarClock className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                    <h2>{isAr ? 'سجل الزيارات السابقة' : 'Recent Clinic Visits'}</h2>
                  </div>
                  {canEditClinical && (
                    <button
                      type="button"
                      onClick={() => {
                        resetClinicalMutations();
                        setEditingVisit(null);
                        setEntryModal('visit');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:border-teal-500 focus-ring"
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{isAr ? 'تسجيل زيارة' : 'Add Visit'}</span>
                    </button>
                  )}
                </div>

                {patient.visits.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)] py-4">
                    {isAr ? 'لا توجد زيارات مسجلة حتى الآن.' : 'No recorded clinic visits yet.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {patient.visits.map((visit) => {
                      const itemKey = `visit:${visit.visit_id}`;
                      const isConfirming = confirmDeleteKey === itemKey;
                      return (
                        <div
                          key={visit.visit_id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 p-3.5 space-y-1.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="text-sm font-bold text-[var(--text-primary)]">
                              {visit.reason || (isAr ? 'زيارة متابعة' : 'Clinic visit')}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-md bg-[var(--surface-card)] px-2 py-0.5 text-[11px] font-mono text-[var(--text-muted)] border border-[var(--border-subtle)]">
                                {visit.visited_at.slice(0, 10)} • {visit.approval_status}
                              </span>
                              {canEditClinical && (
                                <>
                                  <button
                                    type="button"
                                    aria-label={isAr ? 'تعديل الزيارة' : 'Edit visit'}
                                    onClick={() => {
                                      resetClinicalMutations();
                                      setEditingVisit(visit);
                                      setEntryModal('visit');
                                    }}
                                    className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-teal-600 focus-ring"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {isConfirming ? (
                                    <div className="flex items-center gap-1">
                                      <button
                                        type="button"
                                        disabled={deleteVisitMutation.isPending}
                                        onClick={() => {
                                          void deleteVisitMutation
                                            .mutateAsync({ patient_id: patient.patient_id, visit_id: visit.visit_id })
                                            .then(() => setConfirmDeleteKey(null));
                                        }}
                                        className="rounded bg-rose-600 px-2 py-0.5 text-[11px] font-semibold text-white hover:bg-rose-500"
                                      >
                                        {isAr ? 'حذف' : 'Delete'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmDeleteKey(null)}
                                        className="rounded px-1.5 py-0.5 text-[11px] text-[var(--text-secondary)] hover:bg-[var(--surface-card)]"
                                      >
                                        {isAr ? 'إلغاء' : 'Cancel'}
                                      </button>
                                    </div>
                                  ) : (
                                    <button
                                      type="button"
                                      aria-label={isAr ? 'حذف الزيارة' : 'Delete visit'}
                                      onClick={() => setConfirmDeleteKey(itemKey)}
                                      className="rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-card)] hover:text-rose-600 focus-ring"
                                    >
                                      <Trash2 className="h-3.5 w-3.5" />
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </div>
                          {visit.summary_text && (
                            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                              {visit.summary_text}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          ) : !isSummaryApproved ? (
            /* Approval Gate Enforcement for Read-Aloud */
            <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-8 text-center space-y-4" role="alert">
              <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/20 text-amber-700 dark:text-amber-300">
                <Lock className="h-7 w-7" aria-hidden="true" />
              </div>
              <h2 className="text-lg font-bold text-[var(--text-primary)]">
                {isAr
                  ? 'القراءة الصوتية تتطلب اعتماد الطبيب أولاً'
                  : 'Read-Aloud Audio Requires Doctor Approval First'}
              </h2>
              <p className="mx-auto max-w-md text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
                {isAr
                  ? 'وفقاً لقواعد السلامة السريرية (القسم 4)، لا يتم تحويل أي ملخص طبي إلى صوت مسموع للمريض إلا بعد مراجعته واعتماده من الطبيب.'
                  : 'Per MedAssist clinical safety rules, patient-facing record summaries cannot be synthesized into read-aloud audio until reviewed and approved by a doctor.'}
              </p>
              <button
                type="button"
                onClick={() => setActiveTab('overview')}
                className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring"
              >
                <Sparkles className="h-4 w-4" aria-hidden="true" />
                <span>
                  {isAr ? 'الانتقال إلى الملخص لاعتماده' : 'Go to Summary Tab to Review & Approve'}
                </span>
              </button>
            </div>
          ) : (
            <QueryBoundary query={readAloudQuery} errorTitle="Could not generate read-aloud audio">
              {(readAloudData) => (
                <ReadAloudSectionPlayer
                  data={readAloudData}
                  onSpeedChange={(newSpeed) => setPlaybackSpeed(newSpeed)}
                />
              )}
            </QueryBoundary>
          )}

          {canEditClinical && (
            <AddClinicalEntryModal
              kind={entryModal}
              patientId={patient.patient_id}
              language={selectedLang}
              initialHistory={editingHistory}
              initialMedication={editingMedication}
              initialVisit={editingVisit}
              isDoctorMissingId={!user?.doctor_id}
              doctors={doctorsQuery.data ?? []}
              isSubmitting={
                addHistoryMutation.isPending ||
                updateHistoryMutation.isPending ||
                addMedicationMutation.isPending ||
                updateMedicationMutation.isPending ||
                addVisitMutation.isPending ||
                updateVisitMutation.isPending
              }
              errorMessage={
                (addHistoryMutation.error instanceof Error && addHistoryMutation.error.message) ||
                (updateHistoryMutation.error instanceof Error && updateHistoryMutation.error.message) ||
                (addMedicationMutation.error instanceof Error && addMedicationMutation.error.message) ||
                (updateMedicationMutation.error instanceof Error && updateMedicationMutation.error.message) ||
                (addVisitMutation.error instanceof Error && addVisitMutation.error.message) ||
                (updateVisitMutation.error instanceof Error && updateVisitMutation.error.message) ||
                null
              }
              onClose={clearEntryModal}
              onAddHistory={async (req) => {
                if (editingHistory?.id != null) {
                  await updateHistoryMutation.mutateAsync({ ...req, history_id: editingHistory.id });
                } else {
                  await addHistoryMutation.mutateAsync(req);
                }
                clearEntryModal();
              }}
              onAddMedication={async (req) => {
                if (editingMedication?.id != null) {
                  await updateMedicationMutation.mutateAsync({ ...req, medication_id: editingMedication.id });
                } else {
                  await addMedicationMutation.mutateAsync(req);
                }
                clearEntryModal();
              }}
              onAddVisit={async (req) => {
                if (editingVisit) {
                  await updateVisitMutation.mutateAsync({ ...req, visit_id: editingVisit.visit_id });
                } else {
                  await addVisitMutation.mutateAsync(req);
                }
                clearEntryModal();
              }}
            />
          )}
        </div>
      )}
    </QueryBoundary>
  );
};

export default PatientDetailPage;

