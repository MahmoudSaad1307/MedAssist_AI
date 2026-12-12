import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import {
  Users,
  UserPlus,
  Search,
  Volume2,
  Stethoscope,
  ArrowRight,
  Calendar,
  Phone,
  CheckCircle2,
} from 'lucide-react';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { usePatientsList, useRegisterPatient } from '../api/patients.queries';
import { RegisterPatientModal } from '../components/RegisterPatientModal';
import type { Patient, RegisterPatientRequest } from '../models/patient';

const PatientsListPage: React.FC = () => {
  const { user } = useAuthStore();
  const { language } = usePreferencesStore();
  const [search, setSearch] = useState('');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [createdPatient, setCreatedPatient] = useState<Patient | null>(null);

  const isPatient = user?.role === 'patient';
  const listQuery = usePatientsList({ search: search || null, limit: 50 }, !isPatient);
  const registerMutation = useRegisterPatient();

  const isAr = language === 'ar';

  if (isPatient) {
    return (
      <Navigate
        to={user?.patient_id ? `/patients/${user.patient_id}` : '/portal/patient'}
        replace
      />
    );
  }

  const handleRegister = async (payload: RegisterPatientRequest) => {
    const created = await registerMutation.mutateAsync(payload);
    setCreatedPatient(created);
    setIsModalOpen(false);
  };

  return (
    <div className="space-y-6 text-start">
      {/* Mahmoud Feature Navigation Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <Link
            to="/patients"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl bg-teal-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-xs"
          >
            <Users className="h-4 w-4" />
            <span>{isAr ? '① سجل المرضى (P1–P2)' : '① Patient Registry (P1–P2)'}</span>
          </Link>
          <Link
            to="/patients/briefing"
            className="inline-flex min-h-[38px] items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] transition"
          >
            <Stethoscope className="h-4 w-4 text-teal-600 dark:text-teal-400" />
            <span>{isAr ? 'الإيجاز اليومي للطبيب' : 'Daily Doctor Briefing'}</span>
          </Link>
        </div>
      </div>

      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-5">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs font-semibold text-teal-600 dark:text-teal-400">
            <Users className="h-4 w-4" aria-hidden="true" />
            <span>
              {isAr
                ? 'بيانات المرضى والتلخيص الصوتي (محمود • P1–P5)'
                : 'Patient Data, Summarization & Read-Aloud (Mahmoud • P1–P5)'}
            </span>
          </div>
          <h1 className="text-2xl font-bold text-[var(--text-primary)]">
            {isAr ? 'سجل المرضى والملخصات السريرية' : 'Patient Registry & Clinical Summaries'}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isAr
              ? 'تسجيل واسترجاع ملفات المرضى، التلخيص بالذكاء الاصطناعي، والقراءة الصوتية المعتمدة من الطبيب.'
              : 'Synthetic patient registration, plain-language AI record summarization, and doctor-approved read-aloud narration.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <Link
            to="/patients/briefing"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring transition"
          >
            <Stethoscope className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <span>{isAr ? 'الإيجاز اليومي للطبيب (⑬)' : 'Daily Doctor Briefing (⑬)'}</span>
          </Link>

          <button
            type="button"
            onClick={() => {
              registerMutation.reset();
              setIsModalOpen(true);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
          >
            <UserPlus className="h-4 w-4" aria-hidden="true" />
            <span>{isAr ? 'تسجيل مريض جديد (P1)' : 'Register New Patient (P1)'}</span>
          </button>
        </div>
      </div>

      {createdPatient && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-800 dark:text-emerald-200"
        >
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" />
            <span>
              {isAr
                ? `تم تسجيل المريض ${createdPatient.full_name} بنجاح (${createdPatient.patient_id}).`
                : `Patient ${createdPatient.full_name} registered (${createdPatient.patient_id}).`}
            </span>
          </div>
          <Link
            to={`/patients/${createdPatient.patient_id}`}
            className="font-bold underline hover:opacity-80"
          >
            {isAr ? 'فتح الملف الطبي' : 'Open Record'}
          </Link>
        </div>
      )}

      {/* Search Bar */}
      <div className="relative max-w-md">
        <Search
          className="pointer-events-none absolute top-1/2 -translate-y-1/2 start-3.5 h-4 w-4 text-[var(--text-muted)]"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={
            isAr ? 'ابحث باسم المريض أو الرقم التعريفي...' : 'Search by patient name or ID...'
          }
          aria-label="Search patients by name or ID"
          className="w-full min-h-[44px] rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-10 pe-4 py-2 text-sm text-[var(--text-primary)] focus-ring"
        />
      </div>

      {/* Patient Cards Grid */}
      <QueryBoundary query={listQuery} emptyTitle={isAr ? 'لا يوجد مرضى مطابقون' : 'No matching patients found'}>
        {(data) => (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
            {data.items.map((patient) => (
              <div
                key={patient.patient_id}
                className="flex flex-col justify-between rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 shadow-xs hover:border-teal-500/60 transition space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="rounded-lg bg-teal-500/10 px-2.5 py-1 text-xs font-mono font-bold text-teal-700 dark:text-teal-300">
                      {patient.patient_id}
                    </span>
                    <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] font-semibold uppercase text-[var(--text-secondary)]">
                      {patient.language} • {patient.gender}
                    </span>
                  </div>

                  <div>
                    <h2 className="text-base font-bold text-[var(--text-primary)]">
                      {patient.full_name}
                    </h2>
                    {patient.address && (
                      <p className="text-xs text-[var(--text-secondary)]">{patient.address}</p>
                    )}
                  </div>

                  <div className="space-y-1.5 pt-1 text-xs text-[var(--text-secondary)]">
                    <div className="flex items-center gap-2">
                      <Calendar className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                      <span>DOB: {patient.date_of_birth}</span>
                    </div>
                    {patient.phone && (
                      <div className="flex items-center gap-2">
                        <Phone className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
                        <span className="font-mono">{patient.phone}</span>
                      </div>
                    )}
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center gap-2">
                  <Link
                    to={`/patients/${patient.patient_id}`}
                    className="inline-flex flex-1 min-h-[42px] items-center justify-center gap-1.5 rounded-xl bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring transition"
                  >
                    <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{isAr ? 'الملف الطبي والقراءة الصوتية' : 'Record & Read-Aloud'}</span>
                    <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden="true" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </QueryBoundary>

      <RegisterPatientModal
        isOpen={isModalOpen}
        isSubmitting={registerMutation.isPending}
        errorMessage={
          registerMutation.error instanceof Error ? registerMutation.error.message : null
        }
        onClose={() => {
          registerMutation.reset();
          setIsModalOpen(false);
        }}
        onSubmit={handleRegister}
      />
    </div>
  );
};

export default PatientsListPage;

