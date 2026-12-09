import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertTriangle,
  CheckSquare,
  Stethoscope,
  Users,
  FileCheck2,
  ClipboardList,
  Search,
  CheckCircle2,
  Loader2,
} from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ReviewQueueItem, SafetyAlert } from '@/features/clinic/mocks/clinic.data';

const DoctorDashboardPage: React.FC = () => {
  const { user } = useAuthStore();
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';

  const [alerts, setAlerts] = useState<SafetyAlert[]>([]);
  const [queue, setQueue] = useState<ReviewQueueItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [resolvingId, setResolvingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    Promise.all([clinicApi.getAlerts('open'), clinicApi.getReviewQueue('pending')])
      .then(([alertsList, queueList]) => {
        setAlerts(alertsList);
        setQueue(queueList);
      })
      .catch((err) => setErrorMsg(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, []);

  const handleResolveAlert = async (alertId: string) => {
    setResolvingId(alertId);
    setErrorMsg(null);
    try {
      await clinicApi.resolveAlert(alertId);
      setAlerts((prev) => prev.filter((a) => a.alert_id !== alertId));
    } catch (err) {
      setErrorMsg(getErrorMessage(err));
    } finally {
      setResolvingId(null);
    }
  };

  return (
    <div className="space-y-8 text-start">
      <div className="rounded-3xl border border-[var(--border-default)] bg-gradient-to-br from-teal-500/12 via-[var(--surface-card)] to-[var(--surface-card)] p-6 sm:p-8 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1.5">
          <p className="text-xs font-bold text-teal-700 dark:text-teal-300">
            {isAr ? 'لوحة عمل الطبيب' : 'Clinician Workspace'}
          </p>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)]">
            {isAr ? `مرحباً، ${user?.full_name ?? 'دكتور'}` : `Welcome, ${user?.full_name ?? 'Doctor'}`}
          </h1>
          <p className="text-xs sm:text-sm text-[var(--text-secondary)]">
            {isAr
              ? 'الإيجاز اليومي، التنبيهات السريرية العاجلة، وصندوق الاعتماد الطبي الموحد.'
              : 'Daily clinical briefing, urgent safety alerts, and unified approval queue.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <Link
            to="/patients/briefing"
            className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500 transition"
          >
            <Stethoscope className="h-4 w-4" />
            <span>{isAr ? 'الإيجاز اليومي' : 'Daily Briefing'}</span>
          </Link>
          <Link
            to="/doctor/review-queue"
            className="inline-flex h-11 items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-4 text-xs font-bold hover:bg-[var(--surface-subtle)] transition"
          >
            <CheckSquare className="h-4 w-4 text-teal-600" />
            <span>
              {isAr ? `صندوق الاعتماد (${queue.length})` : `Approvals (${queue.length})`}
            </span>
          </Link>
        </div>
      </div>

      {/* Urgent & Elevated Safety Alerts */}
      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      <section className="space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <AlertTriangle className="h-5 w-5 text-red-600" />
          <span>{isAr ? `تنبيهات السلامة السريرية المفتوحة (${alerts.length})` : `Open Safety Alerts (${alerts.length})`}</span>
        </h2>

        {loading ? (
          <div className="space-y-3">
            <div className="h-20 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
            <div className="h-20 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
          </div>
        ) : alerts.length === 0 ? (
          <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 flex items-center gap-2.5 text-xs font-semibold text-emerald-800 dark:text-emerald-200">
            <CheckCircle2 className="h-4 w-4" />
            <span>{isAr ? 'لا توجد تنبيهات سريرية مفتوحة حالياً.' : 'No open safety alerts.'}</span>
          </div>
        ) : (
          <div className="space-y-3">
            {alerts.map((alt) => (
              <div
                key={alt.alert_id}
                className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                  alt.priority === 'urgent'
                    ? 'border-red-500/40 bg-red-500/10'
                    : 'border-amber-500/40 bg-amber-500/10'
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-md px-2 py-0.5 text-[10px] font-extrabold ${
                        alt.priority === 'urgent'
                          ? 'bg-red-600 text-white'
                          : 'bg-amber-600 text-white'
                      }`}
                    >
                      {alt.priority === 'urgent' ? (isAr ? 'عاجل' : 'URGENT') : isAr ? 'مرتفع' : 'ELEVATED'}
                    </span>
                    <span className="text-sm font-bold text-[var(--text-primary)]">{alt.patient_name}</span>
                  </div>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isAr ? alt.reason_ar : alt.reason_en || alt.reason_ar}
                  </p>
                </div>
                <div className="flex gap-2 shrink-0">
                  <Link
                    to={`/patients/${alt.patient_id}`}
                    className="inline-flex h-9 items-center rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                  >
                    {isAr ? 'ملف المريض' : 'Open Chart'}
                  </Link>
                  <button
                    type="button"
                    disabled={resolvingId === alt.alert_id}
                    onClick={() => handleResolveAlert(alt.alert_id)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-3 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-60"
                  >
                    {resolvingId === alt.alert_id && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    <span>{isAr ? 'تأكيد المراجعة' : 'Mark Reviewed'}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Doctor Workspace Quick Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/patients" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2">
          <Users className="h-5 w-5 text-teal-600" />
          <h3 className="text-sm font-bold">{isAr ? 'سجل المرضى والملاحظات' : 'Patients & Notes'}</h3>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'عرض الملفات وتوليد مسودات SOAP' : 'Patient charts & clinical notes'}</p>
        </Link>
        <Link to="/medical-records/lab-review" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2">
          <FileCheck2 className="h-5 w-5 text-teal-600" />
          <h3 className="text-sm font-bold">{isAr ? 'مراجعة استخراج التحاليل' : 'Lab OCR Review'}</h3>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'مطابقة القيم مع التقرير الأصلي' : 'Verify extracted lab values'}</p>
        </Link>
        <Link to="/followups/doctor" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2">
          <ClipboardList className="h-5 w-5 text-teal-600" />
          <h3 className="text-sm font-bold">{isAr ? 'فرز المتابعات' : 'Follow-up Triage'}</h3>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'متابعة ردود المرضى بعد الزيارة' : 'Review post-visit check-ins'}</p>
        </Link>
        <Link to="/knowledge" className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 transition space-y-2">
          <Search className="h-5 w-5 text-teal-600" />
          <h3 className="text-sm font-bold">{isAr ? 'قاعدة المعرفة (RAG)' : 'Medical Knowledge'}</h3>
          <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'البحث في المراجع الطبية المعتمدة' : 'Grounded clinical guidelines'}</p>
        </Link>
      </div>
    </div>
  );
};

export default DoctorDashboardPage;
