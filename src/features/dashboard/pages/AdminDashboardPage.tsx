import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Stethoscope, UserCheck, FileText, Sliders, Calendar, Users } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';

const AdminDashboardPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [doctorCount, setDoctorCount] = useState<number | null>(null);
  const [branchCount, setBranchCount] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    Promise.all([clinicApi.getDoctors(), clinicApi.getBranches()])
      .then(([d, b]) => {
        setDoctorCount(d.length);
        setBranchCount(b.length);
      })
      .catch((err) => setErrorMsg(getErrorMessage(err)));
  }, []);

  return (
    <div className="space-y-8 text-start">
      <div className="border-b border-[var(--border-default)] pb-4">
        <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'لوحة إدارة العيادة والعمليات' : 'Clinic Operations & Admin Dashboard'}
        </h1>
        <p className="text-xs sm:text-sm text-[var(--text-secondary)] mt-1">
          {isAr
            ? 'إدارة الأطباء، حسابات المستخدمين، قاعدة المعرفة الطبية، وضبط عتبات السلامة السريرية.'
            : 'Manage doctors, user accounts, knowledge base ingestion, and clinical safety rules.'}
        </p>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
          <p className="text-xs text-[var(--text-muted)]">{isAr ? 'الأطباء المسجلون' : 'Active Doctors'}</p>
          <p className="text-3xl font-extrabold text-teal-600 mt-1 tabular-nums">{doctorCount ?? '—'}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
          <p className="text-xs text-[var(--text-muted)]">{isAr ? 'فروع العيادة' : 'Clinic Branches'}</p>
          <p className="text-3xl font-extrabold text-teal-600 mt-1 tabular-nums">{branchCount ?? '—'}</p>
        </div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
          <p className="text-xs text-[var(--text-muted)]">{isAr ? 'حالة بوابة الذكاء المحلي' : 'Local AI Gateway'}</p>
          <p className="text-lg font-extrabold text-emerald-600 mt-2">{isAr ? 'نشط ومحمي' : 'Active & Secured'}</p>
        </div>
      </div>

      {/* Admin Tools */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
        <Link to="/admin/doctors" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <Stethoscope className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'إدارة الأطباء والتخصصات' : 'Manage Doctors'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'إضافة أطباء جدد وتحديث رسوم الكشف وأيام العمل.' : 'Add doctors and update consultation fees.'}</p>
        </Link>

        <Link to="/admin/users" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <UserCheck className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'إدارة المستخدمين والصلاحيات' : 'Users & Access'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'عرض حسابات المرضى والأطباء وحالة التفعيل.' : 'View registered patients, doctors, and roles.'}</p>
        </Link>

        <Link to="/knowledge/documents" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <FileText className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'إدارة مستندات المعرفة (RAG)' : 'Knowledge Documents'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'رفع وفهرسة الأدلة الإرشادية المعتمدة.' : 'Upload and index approved medical guidelines.'}</p>
        </Link>

        <Link to="/admin/safety-rules" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <Sliders className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'قواعد التنبيه السريري' : 'Safety Rules Config'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'مراجعة وضبط عتبات الإنذار الحتمية (SpO2، الضغط، الحرارة).' : 'Configure deterministic clinical alert thresholds.'}</p>
        </Link>

        <Link to="/patients" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <Users className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'سجل المرضى' : 'Patients Directory'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'استعراض ملفات المرضى والتسجيل الإداري.' : 'Administrative patient directory.'}</p>
        </Link>

        <Link to="/appointments" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2.5">
          <Calendar className="h-6 w-6 text-teal-600" />
          <h2 className="text-base font-bold">{isAr ? 'جدول المواعيد العام' : 'Appointments Overview'}</h2>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'متابعة حجوزات العيادة والمواعيد.' : 'Monitor clinic bookings and schedules.'}</p>
        </Link>
      </div>
    </div>
  );
};

export default AdminDashboardPage;
