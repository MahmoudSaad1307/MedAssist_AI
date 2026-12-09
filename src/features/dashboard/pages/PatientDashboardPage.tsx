import React from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  Activity,
  FileText,
  FileCheck2,
  Bell,
  Clock,
  BookOpen,
  ClipboardList,
  ShieldCheck,
} from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';

const PatientDashboardPage: React.FC = () => {
  const { user } = useAuthStore();
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const patientId = user?.patient_id ?? '';

  const quickActions = [
    {
      to: '/appointments/book',
      title: isAr ? 'حجز موعد جديد' : 'Book Appointment',
      desc: isAr ? 'احجز مع طبيبك أو بالمساعد الذكي' : 'Schedule with a specialist',
      icon: Calendar,
    },
    {
      to: '/symptoms/report',
      title: isAr ? 'تسجيل الأعراض قبل الزيارة' : 'Report Symptoms',
      desc: isAr ? 'صوتياً أو كتابياً لمراجعة الطبيب' : 'Voice or text symptom intake',
      icon: Activity,
    },
    ...(patientId
      ? [{
          to: `/patients/${patientId}`,
          title: isAr ? 'ملفي الطبي والاستماع الصوتي' : 'My Record & Audio',
          desc: isAr ? 'الملخص المعتمد والأدوية بالصوت' : 'Approved summary & read-aloud',
          icon: FileText,
        }]
      : []),
    {
      to: '/my-labs',
      title: isAr ? 'نتائج تحاليلي المعتمدة' : 'My Lab Results',
      desc: isAr ? 'رسوم توضيحية ونطاقات مرجعية' : 'Validated charts & ranges',
      icon: FileCheck2,
    },
    {
      to: '/timeline',
      title: isAr ? 'الخط الزمني الصحي' : 'Health Timeline',
      desc: isAr ? 'سجل الزيارات والتحاليل زمنياً' : 'Chronological care history',
      icon: ClipboardList,
    },
    {
      to: '/reminders',
      title: isAr ? 'التذكيرات الدوائية' : 'Medication Reminders',
      desc: isAr ? 'تذكيرات نصية وبصرية وصوتية' : 'Text, visual & audio alerts',
      icon: Bell,
    },
    {
      to: '/followups',
      title: isAr ? 'استبيان ما بعد الزيارة' : 'Post-Visit Follow-up',
      desc: isAr ? 'أخبر طبيبك بتطور حالتك' : 'Share your recovery progress',
      icon: Clock,
    },
    {
      to: '/education',
      title: isAr ? 'المكتبة التثقيفية' : 'Education Library',
      desc: isAr ? 'مقالات طبية معتمدة من الأطباء' : 'Doctor-reviewed health guides',
      icon: BookOpen,
    },
  ];

  return (
    <div className="space-y-8 text-start">
      <div className="rounded-3xl border border-[var(--border-default)] bg-gradient-to-br from-teal-500/12 via-[var(--surface-card)] to-[var(--surface-card)] p-6 sm:p-8">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-2">
            <p className="text-xs font-bold text-teal-700 dark:text-teal-300">
              {isAr ? 'مرحباً بك في بوابة المريض' : 'Welcome to Patient Portal'}
            </p>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)]">
              {isAr ? `أهلاً، ${user?.full_name ?? 'مريضنا العزيز'}` : `Hello, ${user?.full_name ?? 'Patient'}`}
            </h1>
            <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-xl">
              {isAr
                ? 'تابع مواعيدك، استمع لملفك الطبي المعتمد، واطلع على نتائج تحاليلك بأمان كامل.'
                : 'Manage appointments, listen to your verified record, and track your lab results safely.'}
            </p>
          </div>
          <Link
            to="/appointments/book"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 text-xs font-bold text-white hover:bg-teal-500 transition shrink-0"
          >
            <Calendar className="h-4 w-4" />
            <span>{isAr ? 'احجز موعداً الآن' : 'Book Appointment'}</span>
          </Link>
        </div>
      </div>

      {/* Quick Actions Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {quickActions.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.to}
              to={card.to}
              className="group rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 hover:shadow-md transition flex flex-col gap-3"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 group-hover:bg-teal-600 group-hover:text-white transition">
                <Icon className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold text-[var(--text-primary)]">{card.title}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-1">{card.desc}</p>
              </div>
            </Link>
          );
        })}
      </div>

      {/* Privacy & Doctor Verification Banner */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 flex items-center gap-3 text-xs text-[var(--text-secondary)]">
        <ShieldCheck className="h-5 w-5 text-teal-600 shrink-0" />
        <span>
          {isAr
            ? 'جميع الملخصات الصوتية ونتائج التحاليل والمقالات الظاهرة في حسابك قد تمت مراجعتها واعتمادها من الطبيب المختص.'
            : 'All audio summaries, lab explanations, and educational guides shown here are verified by a licensed physician.'}
        </span>
      </div>
    </div>
  );
};

export default PatientDashboardPage;
