import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { MapPin, Phone, Clock, Calendar, AlertTriangle } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ClinicBranch } from '@/features/clinic/mocks/clinic.data';

const ContactPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [branches, setBranches] = useState<ClinicBranch[]>([]);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    clinicApi
      .getBranches()
      .then(setBranches)
      .catch((err) => setErrorMsg(getErrorMessage(err)));
  }, []);

  return (
    <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 space-y-10 text-start">
      <div className="space-y-2 border-b border-[var(--border-default)] pb-6">
        <h1 className="text-3xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'الفروع والتواصل' : 'Clinic Branches & Contact'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {isAr ? 'يسعدنا تواصلكم لحجز المواعيد أو الاستفسار عن الخدمات الطبية.' : 'Reach out for booking support or general clinic inquiries.'}
        </p>
      </div>

      <div className="rounded-2xl border border-red-500/30 bg-red-500/10 p-4 flex items-center gap-3 text-sm text-red-900 dark:text-red-200">
        <AlertTriangle className="h-5 w-5 shrink-0 text-red-600" />
        <p>
          {isAr
            ? 'تنبيه هام: هذه المنصة مخصصة للمتابعة والحجز وليس لاستقبال حالات الطوارئ الحرجة. في حالات الطوارئ يرجى الاتصال بالإسعاف 123 فوراً.'
            : 'Important: For medical emergencies please call 123 or go to the nearest emergency room immediately.'}
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 space-y-4">
          {errorMsg && (
            <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
              {errorMsg}
            </div>
          )}
          {branches.map((br) => (
            <div key={br.branch_id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-2.5">
              <h2 className="text-base font-bold text-[var(--text-primary)] flex items-center gap-2">
                <MapPin className="h-4 w-4 text-teal-600" />
                <span>{isAr ? br.name_ar : br.name_en}</span>
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">{isAr ? br.address_ar : br.address_en}</p>
              <p className="text-xs text-[var(--text-muted)] flex items-center gap-2">
                <Clock className="h-3.5 w-3.5" />
                <span>{isAr ? br.working_hours_ar : br.working_hours_en}</span>
              </p>
              <p className="text-xs font-bold text-teal-600 flex items-center gap-2">
                <Phone className="h-3.5 w-3.5" />
                <bdi dir="ltr" className="font-mono">{br.phone}</bdi>
              </p>
            </div>
          ))}
        </div>

        <div className="lg:col-span-6 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-5 flex flex-col justify-between">
          <div className="space-y-3">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              {isAr ? 'حجز المواعيد والمتابعة الطبية' : 'Appointment Booking & Patient Care'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'لحجز أو تعديل موعدك مع أحد استشاريي العيادة أو متابعة نتائج التحاليل، يمكنك استخدام بوابة المرضى أو الاتصال مباشرة بأقرب فرع عبر الأرقام الموضحة.'
                : 'To schedule or reschedule a visit or follow up on lab results, sign in to the Patient Portal or call your nearest clinic branch directly.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3 pt-2">
            <Link
              to="/appointments/book"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-500 transition"
            >
              <Calendar className="h-4 w-4" />
              <span>{isAr ? 'احجز موعدك الآن' : 'Book an Appointment'}</span>
            </Link>
            <Link
              to="/doctors"
              className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] px-5 text-sm font-bold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition"
            >
              <span>{isAr ? 'دليل الأطباء' : 'Browse Doctors'}</span>
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ContactPage;
