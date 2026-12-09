import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope, HeartPulse, Activity, Wind, Baby, FlaskConical, ArrowLeft, ArrowRight } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { Specialty } from '@/features/clinic/mocks/clinic.data';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Stethoscope,
  HeartPulse,
  Activity,
  Wind,
  Baby,
  FlaskConical,
};

const SpecialtiesPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    clinicApi
      .getSpecialties()
      .then(setSpecialties)
      .catch((err) => setErrorMsg(getErrorMessage(err)));
  }, []);

  return (
    <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 space-y-8 text-start">
      <div className="space-y-2 border-b border-[var(--border-default)] pb-6">
        <h1 className="text-3xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'التخصصات والعيادات الطبية' : 'Medical Specialties & Clinics'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)] max-w-2xl">
          {isAr
            ? 'اختر التخصص الطبي المطلوب للاطلاع على الأطباء الاستشاريين المتاحين وحجز موعدك.'
            : 'Choose a medical specialty to browse available consultants and book your appointment.'}
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
        {specialties.map((spec) => {
          const Icon = ICON_MAP[spec.icon_name] ?? Stethoscope;
          return (
            <div
              key={spec.specialty_id}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 flex flex-col justify-between gap-5 hover:border-teal-500/60 hover:shadow-md transition"
            >
              <div className="space-y-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
                  <Icon className="h-6 w-6" />
                </div>
                <h2 className="text-lg font-bold text-[var(--text-primary)]">
                  {isAr ? spec.name_ar : spec.name_en}
                </h2>
                <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
                  {isAr ? spec.description_ar : spec.description_en}
                </p>
              </div>
              <Link
                to={`/doctors?specialty=${spec.specialty_id}`}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500 transition"
              >
                <span>{isAr ? 'عرض أطباء التخصص' : 'View Specialists'}</span>
                {isAr ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
              </Link>
            </div>
          );
        })}
      </div>
    </div>
  );
};

export default SpecialtiesPage;
