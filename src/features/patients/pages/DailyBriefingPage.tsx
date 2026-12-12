import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  Stethoscope,
  Calendar,
  AlertTriangle,
  Clock,
  CheckCircle2,
  UserCheck,
  RefreshCw,
} from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import { useDailyBriefing, useRefreshDailyBriefing } from '../api/patients.queries';
import type { RecordLanguage } from '../models/patient';

const DailyBriefingPage: React.FC = () => {
  const { user } = useAuthStore();
  const appLang = usePreferencesStore((state) => state.language);
  const [selectedLang, setSelectedLang] = useState<RecordLanguage>(appLang);
  const isAdmin = user?.role === 'admin';
  const [doctorId, setDoctorId] = useState(user?.doctor_id ?? '');

  const doctorsQuery = useQuery({
    queryKey: ['clinic', 'doctors', 'briefing'] as const,
    queryFn: () => clinicApi.getDoctors(),
    enabled: isAdmin,
    staleTime: 5 * 60 * 1000,
  });
  const doctorList = doctorsQuery.data;

  useEffect(() => {
    if (user?.role === 'doctor' && user.doctor_id) {
      setDoctorId(user.doctor_id);
      return;
    }
    if (!doctorId) {
      if (user?.doctor_id) {
        setDoctorId(user.doctor_id);
      } else if (isAdmin && doctorList && doctorList.length > 0 && doctorList[0]) {
        setDoctorId(doctorList[0].doctor_id);
      }
    }
  }, [doctorId, isAdmin, user?.role, user?.doctor_id, doctorList]);
  const doctors = doctorList ?? [];

  const briefingQuery = useDailyBriefing(
    {
      doctor_id: doctorId,
      language: selectedLang,
    },
    Boolean(doctorId)
  );
  const refreshMutation = useRefreshDailyBriefing();

  const isAr = selectedLang === 'ar';

  return (
    <div className="space-y-6 text-start">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/patients"
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-ring rounded-lg px-2 py-1"
        >
          <ArrowLeft className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
          <span>{isAr ? 'العودة إلى سجل المرضى' : 'Back to Patient Registry'}</span>
        </Link>

        <div className="flex flex-wrap items-center gap-2">
          {isAdmin && (
            <select
              value={doctorId}
              onChange={(e) => setDoctorId(e.target.value)}
              aria-label="Select doctor for daily briefing"
              className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] focus-ring"
            >
              {doctors.length === 0 ? (
                <option value={doctorId}>
                  {doctorId || (isAr ? 'اختر الطبيب' : 'Select doctor')}
                </option>
              ) : (
                doctors.map((doc) => (
                  <option key={doc.doctor_id} value={doc.doctor_id}>
                    {isAr
                      ? `${doc.full_name} (${doc.specialty})`
                      : `${doc.full_name_en} (${doc.specialty})`}
                  </option>
                ))
              )}
            </select>
          )}

          <button
            type="button"
            disabled={!doctorId || refreshMutation.isPending}
            onClick={() => {
              if (!doctorId) return;
              refreshMutation.mutate({ doctor_id: doctorId, language: selectedLang });
            }}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring disabled:opacity-50"
          >
            <RefreshCw
              className={`h-3.5 w-3.5 text-teal-600 dark:text-teal-400 ${refreshMutation.isPending ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{isAr ? 'تحديث الإيجاز' : 'Refresh Briefing'}</span>
          </button>

          <div className="flex items-center gap-1 rounded-xl bg-[var(--surface-card)] p-1 border border-[var(--border-default)]">
            <button
              type="button"
              onClick={() => setSelectedLang('ar')}
              aria-pressed={selectedLang === 'ar'}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                selectedLang === 'ar' ? 'bg-teal-600 text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              AR
            </button>
            <button
              type="button"
              onClick={() => setSelectedLang('en')}
              aria-pressed={selectedLang === 'en'}
              className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${
                selectedLang === 'en' ? 'bg-teal-600 text-white' : 'text-[var(--text-secondary)]'
              }`}
            >
              EN
            </button>
          </div>
        </div>
      </div>

      <QueryBoundary query={briefingQuery} errorTitle="Could not load daily doctor briefing">
        {(briefing) => (
          <div className="space-y-6">
            {/* Hero Briefing Card */}
            <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-xs space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-subtle)] pb-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-xs font-semibold text-teal-600 dark:text-teal-400">
                    <Stethoscope className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isAr
                        ? 'الإيجاز اليومي للطبيب (الميزة ⑬ • مجدول 07:00 صباحاً بتوقيت القاهرة)'
                        : 'Daily Doctor Briefing (Feature ⑬ • Scheduled 07:00 Cairo Time)'}
                    </span>
                  </div>
                  <h1 className="text-2xl font-bold text-[var(--text-primary)]">
                    {briefing.doctor_name} — {briefing.date}
                  </h1>
                  <p className="text-xs text-[var(--text-secondary)]">{briefing.specialty}</p>
                </div>

                {/* Summary Stat Pills */}
                <div className="flex items-center gap-3">
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-2.5 text-center">
                    <div className="text-lg font-extrabold text-teal-600 dark:text-teal-400">
                      {briefing.appointments_count}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      {isAr ? 'مواعيد اليوم' : "Today's Visits"}
                    </div>
                  </div>
                  <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-2.5 text-center">
                    <div className="text-lg font-extrabold text-amber-600 dark:text-amber-400">
                      {briefing.pending_approvals_count}
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--text-secondary)]">
                      {isAr ? 'بانتظار الاعتماد' : 'Pending Approvals'}
                    </div>
                  </div>
                </div>
              </div>

              {/* Audio Briefing Player + Written Transcript */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                <AudioPlayer
                  src={briefing.audio_url}
                  transcript={formatBilingualMedicineTranscript(briefing.audio_transcript)}
                  title={
                    isAr
                      ? 'استمع إلى الإيجاز الصوتي اليومي'
                      : 'Listen to Audio Daily Briefing'
                  }
                />
                <TranscriptView
                  transcript={formatBilingualMedicineTranscript(briefing.audio_transcript)}
                  title={
                    isAr ? 'النص المكتوب للإيجاز اليومي' : 'Daily Briefing Written Transcript'
                  }
                />
              </div>
            </div>

            {/* Priority Clinical Alerts + Chronological Agenda */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Priority Alerts */}
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                  <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                  <h2>{isAr ? 'تنبيهات الحالات ذات الأولوية' : 'Priority Case Alerts'}</h2>
                </div>

                {briefing.urgent_alerts.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    {isAr ? 'لا توجد تنبيهات عاجلة اليوم.' : 'No urgent alerts today.'}
                  </p>
                ) : (
                  <div className="space-y-3">
                    {briefing.urgent_alerts.map((alert) => (
                      <div
                        key={alert.alert_id}
                        className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3.5 space-y-1.5"
                      >
                        <div className="flex items-center justify-between">
                          <Link
                            to={`/patients/${alert.patient_id}`}
                            className="text-xs font-bold text-rose-900 dark:text-rose-200 hover:underline"
                          >
                            {alert.patient_name} ({alert.patient_id})
                          </Link>
                          <span className="rounded bg-rose-600 px-2 py-0.5 text-[10px] font-bold uppercase text-white">
                            {alert.severity}
                          </span>
                        </div>
                        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                          {alert.message}
                        </p>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Today's Appointments Schedule */}
              <div className="lg:col-span-2 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4">
                <div className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)] border-b border-[var(--border-subtle)] pb-3">
                  <Calendar className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
                  <h2>{isAr ? 'جدول مواعيد العيادة اليوم' : "Today's Clinic Schedule"}</h2>
                </div>

                <div className="space-y-3">
                  {briefing.agenda_items.length === 0 ? (
                    <p className="text-xs text-[var(--text-muted)] py-4">
                      {isAr
                        ? 'لا توجد مواعيد محجوزة لهذا اليوم.'
                        : 'No appointments scheduled for today.'}
                    </p>
                  ) : (
                    briefing.agenda_items.map((item) => (
                      <div
                        key={item.appointment_id}
                        className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)]/50 p-4"
                      >
                        <div className="flex items-center gap-3">
                          <div className="flex h-10 w-16 shrink-0 items-center justify-center rounded-lg bg-teal-500/10 font-mono text-xs font-bold text-teal-700 dark:text-teal-300">
                            <Clock className="h-3.5 w-3.5 me-1" aria-hidden="true" />
                            {item.time}
                          </div>
                          <div>
                            <Link
                              to={`/patients/${item.patient_id}`}
                              className="text-sm font-bold text-[var(--text-primary)] hover:text-teal-600"
                            >
                              {item.patient_name}
                            </Link>
                            <p className="text-xs text-[var(--text-secondary)]">{item.reason}</p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                            {item.status}
                          </span>
                          <Link
                            to={`/patients/${item.patient_id}`}
                            className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
                          >
                            <UserCheck className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{isAr ? 'فتح الملف' : 'Open Chart'}</span>
                          </Link>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </QueryBoundary>
    </div>
  );
};

export default DailyBriefingPage;

