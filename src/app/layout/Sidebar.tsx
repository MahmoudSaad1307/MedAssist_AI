import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  LayoutDashboard,
  Users,
  Calendar,
  Bell,
  ClipboardList,
  ClipboardCheck,
  Search,
  BookOpen,
  Library,
  FileText,
  Stethoscope,
  ShieldCheck,
  Activity,
  CheckSquare,
  Clock,
  UserCheck,
  FileCheck2,
  Settings,
  Sliders,
} from 'lucide-react';
import { useAuthStore, getPortalHomePath } from '@/core/auth/auth.store';

interface SidebarProps {
  onItemClick?: () => void;
}

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  end?: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({ onItemClick }) => {
  const { t, i18n } = useTranslation('common');
  const { user } = useAuthStore();
  const role = user?.role ?? 'patient';
  const isAr = i18n.language === 'ar';
  const patientId = user?.patient_id ?? '';

  const patientNav: NavItem[] = [
    { to: '/portal/patient', label: isAr ? 'لوحة المريض' : 'Patient Dashboard', icon: LayoutDashboard, end: true },
    { to: '/doctors', label: t('nav.doctors'), icon: Stethoscope },
    { to: '/appointments/book', label: t('nav.bookAppointment'), icon: Calendar },
    { to: '/appointments', label: t('nav.appointments'), icon: Clock, end: true },
    { to: '/symptoms/report', label: t('nav.symptoms'), icon: Activity },
    ...(patientId
      ? [{ to: `/patients/${patientId}`, label: isAr ? 'ملفي الطبي والاستماع' : 'My Record & Audio', icon: FileText }]
      : []),
    { to: '/my-labs', label: t('nav.myLabs'), icon: FileCheck2 },
    { to: '/timeline', label: t('nav.timeline'), icon: ClipboardList },
    { to: '/reminders', label: t('nav.reminders'), icon: Bell },
    { to: '/followups', label: t('nav.followups'), icon: CheckSquare },
    { to: '/education', label: t('nav.education'), icon: BookOpen },
    { to: '/profile', label: t('nav.profile'), icon: Settings },
  ];

  const doctorNav: NavItem[] = [
    { to: '/portal/doctor', label: isAr ? 'لوحة الطبيب' : 'Doctor Dashboard', icon: LayoutDashboard, end: true },
    { to: '/patients/briefing', label: isAr ? 'الإيجاز اليومي' : 'Daily Briefing', icon: Stethoscope },
    { to: '/patients', label: t('nav.patients'), icon: Users, end: true },
    { to: '/doctor/review-queue', label: t('nav.reviewQueueUnified'), icon: CheckSquare },
    { to: '/medical-records', label: isAr ? 'السجلات الطبية والملفات' : 'Medical Records & Files', icon: FileText, end: true },
    { to: '/medical-records/lab-review', label: isAr ? 'مراجعة التحاليل' : 'Lab Review', icon: FileCheck2 },
    { to: '/followups/doctor', label: isAr ? 'فرز المتابعات' : 'Follow-up Triage', icon: ClipboardList },
    { to: '/knowledge', label: t('nav.knowledge'), icon: Search },
    { to: '/education/generate', label: t('nav.generateContent'), icon: BookOpen },
    { to: '/education/review', label: isAr ? 'مراجعة التثقيف الطبي' : 'Education Review', icon: ClipboardCheck },
    { to: '/education', label: t('nav.education'), icon: Library, end: true },
    { to: '/profile', label: t('nav.profile'), icon: Settings },
  ];

  const adminNav: NavItem[] = [
    { to: '/portal/admin', label: isAr ? 'لوحة إدارة العيادة' : 'Clinic Admin', icon: LayoutDashboard, end: true },
    { to: '/admin/doctors', label: isAr ? 'إدارة الأطباء' : 'Manage Doctors', icon: Stethoscope },
    { to: '/admin/users', label: isAr ? 'إدارة المستخدمين' : 'Manage Users', icon: UserCheck },
    { to: '/knowledge/documents', label: t('nav.documentsAdmin'), icon: FileText },
    { to: '/education', label: t('nav.education'), icon: Library, end: true },
    { to: '/admin/safety-rules', label: isAr ? 'قواعد السلامة السريرية' : 'Safety Rules', icon: Sliders },
    { to: '/patients', label: t('nav.patients'), icon: Users, end: true },
    { to: '/appointments', label: t('nav.appointments'), icon: Calendar },
    { to: '/profile', label: t('nav.profile'), icon: Settings },
  ];

  const items = role === 'doctor' ? doctorNav : role === 'admin' ? adminNav : patientNav;

  return (
    <aside className="flex h-full w-[var(--sidebar-width)] flex-col border-e border-[var(--border-default)] bg-[var(--surface-card)] transition-colors">
      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-4">
        <div className="px-3 text-[11px] font-bold tracking-wide text-[var(--text-muted)]">
          {role === 'doctor'
            ? isAr
              ? 'عيادة الطبيب'
              : 'Doctor Workspace'
            : role === 'admin'
            ? isAr
              ? 'إدارة العيادة'
              : 'Clinic Operations'
            : isAr
            ? 'بوابة المريض'
            : 'Patient Portal'}
        </div>

        <nav className="space-y-1" aria-label={isAr ? 'قائمة البوابة' : 'Portal Navigation'}>
          {items.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                onClick={onItemClick}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3 py-2.5 text-xs font-semibold transition focus-ring ${
                    isActive
                      ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 font-bold'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                <Icon className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
      </div>

      {/* Footer / Safety Badge */}
      <div className="p-3 border-t border-[var(--border-default)] bg-[var(--surface-subtle)]/50">
        <NavLink
          to={getPortalHomePath(role)}
          className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] hover:text-teal-600"
        >
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="leading-tight">{t('sidebar.disclaimer')}</span>
        </NavLink>
      </div>
    </aside>
  );
};
