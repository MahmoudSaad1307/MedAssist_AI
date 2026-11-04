import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore } from '@/dev/dev-store';
import { useReminders } from '../api/reminders.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { ReminderTextCard } from '../components/ReminderTextCard';
import { ReminderVisualCard } from '../components/ReminderVisualCard';
import { ReminderAudioCard } from '../components/ReminderAudioCard';
import { LockScreenSimulator } from '../components/LockScreenSimulator';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/Button';
import { Bell, Settings, RefreshCw } from 'lucide-react';
import { Link } from 'react-router-dom';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import type { ReminderItem } from '../models/reminder';

type FilterTab = 'all' | 'pending' | 'handled';

const RemindersCenterPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { role } = useDevStore();
  const patientId = role === 'patient' ? 'pat_001' : 'pat_001';

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [selectedForSim, setSelectedForSim] = useState<ReminderItem | null>(null);

  const remindersQuery = useReminders({
    patient_id: patientId,
  });

  const filterReminders = (items: ReminderItem[], tab: FilterTab): ReminderItem[] => {
    switch (tab) {
      case 'pending':
        return items.filter((r) => r.status === 'pending' || r.status === 'sent');
      case 'handled':
        return items.filter(
          (r) => r.status === 'taken' || r.status === 'snoozed' || r.status === 'dismissed'
        );
      case 'all':
      default:
        return items;
    }
  };

  const renderReminderItem = (reminder: ReminderItem) => {
    switch (reminder.format) {
      case 'visual':
        return (
          <ReminderVisualCard
            key={reminder.reminder_id}
            reminder={reminder}
            patientId={patientId}
          />
        );
      case 'audio':
        return (
          <ReminderAudioCard
            key={reminder.reminder_id}
            reminder={reminder}
            patientId={patientId}
          />
        );
      case 'text':
      default:
        return (
          <ReminderTextCard
            key={reminder.reminder_id}
            reminder={reminder}
            patientId={patientId}
          />
        );
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'مركز التذكيرات الدوائية' : 'Reminders Center'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'تنبيهات المرضى المخصصة مع دعم التنسيقات المتعددة وحماية خصوصية شاشة القفل (M9, M10)'
              : 'Patient alerts with format-driven rendering and privacy shielding (M9, M10)'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => remindersQuery.refetch()}
            leftIcon={
              <RefreshCw className={`h-3.5 w-3.5 ${remindersQuery.isFetching ? 'animate-spin' : ''}`} />
            }
            aria-label={t('actions.refresh')}
          >
            {t('actions.refresh')}
          </Button>

          <Link to="/reminders/preferences">
            <Button variant="secondary" size="sm" leftIcon={<Settings className="h-4 w-4" />}>
              {isAr ? 'التفضيلات' : 'Preferences'}
            </Button>
          </Link>
        </div>
      </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={150}>
      <QueryBoundary
        query={remindersQuery}
        errorTitle={isAr ? 'فشل تحميل التذكيرات' : 'Failed to load reminders'}
      >
        {(data) => {
          const filtered = filterReminders(data.items, activeTab);
          const activeSimReminder =
            selectedForSim ||
            data.items.find((r) => r.status === 'pending') ||
            data.items[0] ||
            null;

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Reminders List (Left 7 cols) */}
              <div className="lg:col-span-7 space-y-6">
                {/* Tabs */}
                <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as FilterTab)}>
                  <TabsList className="grid w-full grid-cols-3 max-w-xs">
                    <TabsTrigger value="all">{isAr ? `الكل (${data.items.length})` : `All (${data.items.length})`}</TabsTrigger>
                    <TabsTrigger value="pending">{isAr ? 'النشطة' : 'Active'}</TabsTrigger>
                    <TabsTrigger value="handled">{isAr ? 'السابقة' : 'History'}</TabsTrigger>
                  </TabsList>
                </Tabs>

                {filtered.length === 0 ? (
                  <EmptyState
                    icon={Bell}
                    title={isAr ? 'لا توجد تذكيرات' : 'No Reminders Found'}
                    description={
                      activeTab === 'pending'
                        ? (isAr ? 'عمل رائع! لقد استجبت لجميع التذكيرات المجدولة.' : 'Great job! You have answered all your scheduled reminders.')
                        : (isAr ? 'لا توجد تذكيرات تطابق الفلتر المحدد.' : 'No reminders match your selected filter.')
                    }
                  />
                ) : (
                    <div className="space-y-4">
                      {filtered.map((reminder, index) => (
                        <ScrollAnimation
                          key={reminder.reminder_id}
                          variant="fade-up"
                          delay={index * 70}
                        >
                          <div
                            className={`transition rounded-2xl p-1 ${
                              activeSimReminder?.reminder_id === reminder.reminder_id
                                ? 'ring-2 ring-teal-500/50'
                                : ''
                            }`}
                          >
                            <div className="flex items-center justify-between px-2 pb-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedForSim(reminder)}
                                className="text-[11px] font-semibold text-teal-700 dark:text-teal-400 hover:underline flex items-center gap-1 focus-ring rounded"
                              >
                                <span>
                                  {activeSimReminder?.reminder_id === reminder.reminder_id
                                    ? (isAr ? '● نشط في محاكي الخصوصية' : '● Active in Privacy Simulator')
                                    : (isAr ? 'معاينة في محاكي الهاتف ←' : 'Preview in Phone Simulator →')}
                                </span>
                              </button>
                            </div>
                            {renderReminderItem(reminder)}
                          </div>
                        </ScrollAnimation>
                      ))}
                    </div>
                )}
              </div>

              {/* Privacy Lock Screen Simulator (Right 5 cols) */}
              <div className="lg:col-span-5 sticky top-20">
                <ScrollAnimation variant="fade-left" delay={200}>
                  {activeSimReminder ? (
                    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 shadow-sm space-y-4">
                      <LockScreenSimulator reminder={activeSimReminder} />
                    </div>
                  ) : (
                    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-8 text-center text-xs text-[var(--text-muted)]">
                      {isAr ? 'اختر تذكيراً لمعاينة سلوك خصوصية شاشة القفل.' : 'Select a reminder to preview lock screen privacy behavior.'}
                    </div>
                  )}
                </ScrollAnimation>
              </div>
            </div>
          );
        }}
      </QueryBoundary>
      </ScrollAnimation>
    </div>
  );
};

export default RemindersCenterPage;
