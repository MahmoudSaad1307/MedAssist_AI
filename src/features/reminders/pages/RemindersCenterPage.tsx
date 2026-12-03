import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore } from '@/dev/dev-store';
import { useReminders, useReminderPreferences, useUpdateReminderPreferences } from '../api/reminders.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { ReminderTextCard } from '../components/ReminderTextCard';
import { ReminderVisualCard } from '../components/ReminderVisualCard';
import { ReminderAudioCard } from '../components/ReminderAudioCard';
import { LockScreenSimulator } from '../components/LockScreenSimulator';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/Button';
import { Bell, Settings, RefreshCw, SlidersHorizontal, Languages } from 'lucide-react';
import { Link } from 'react-router-dom';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import { reminderFormatLabel, reminderLanguageLabel } from '../models/reminder-labels';
import type { ReminderItem } from '../models/reminder';

type FilterTab = 'all' | 'active' | 'upcoming' | 'history';

/** The most reminders M9 returns at once (contract: 1 to 50, 20 when the page doesn't say). */
const REMINDERS_LIMIT = 50;

/**
 * Which reminders a tab shows, by the contract's statuses (M9). Active: sent and waiting for an answer, or snoozed (it
 * comes back). Upcoming: not sent yet. History: answered ("taken" and "confirm" make it acknowledged) or dismissed.
 */
function inTab(reminder: ReminderItem, tab: FilterTab): boolean {
  switch (tab) {
    case 'active':
      return reminder.status === 'sent' || reminder.status === 'snoozed';
    case 'upcoming':
      return reminder.status === 'pending';
    case 'history':
      return reminder.status === 'acknowledged' || reminder.status === 'dismissed';
    case 'all':
    default:
      return true;
  }
}

/**
 * What needs the patient comes first: reminders waiting for an answer (newest first), then the ones not sent yet
 * (soonest first), then answered ones (newest first). M9 lists all by time, newest first, which put today's later
 * appointment reminders above a medicine reminder that had just arrived. Contract times are all +02:00, so the
 * ISO strings sort by time.
 */
function forPatient(items: ReminderItem[]): ReminderItem[] {
  const group = (reminder: ReminderItem) =>
    reminder.status === 'sent' || reminder.status === 'snoozed' ? 0 : reminder.status === 'pending' ? 1 : 2;
  return [...items].sort((a, b) => {
    const byGroup = group(a) - group(b);
    if (byGroup !== 0) return byGroup;
    return group(a) === 1
      ? a.scheduled_at.localeCompare(b.scheduled_at)
      : b.scheduled_at.localeCompare(a.scheduled_at);
  });
}

const RemindersCenterPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { role } = useDevStore();
  const patientId = role === 'patient' ? 'pat_001' : 'pat_001';

  const [activeTab, setActiveTab] = useState<FilterTab>('all');
  const [selectedForSim, setSelectedForSim] = useState<ReminderItem | null>(null);

  const remindersQuery = useReminders({
    patient_id: patientId,
    limit: REMINDERS_LIMIT,
  });
  const preferences = useReminderPreferences(patientId).data;
  const updatePreferences = useUpdateReminderPreferences();
  const { toast } = useToast();

  // Reminders come in the website's language. Saved in the other one (or before the website's language changed):
  // one tap switches new reminders to the website's language, keeping the format and times.
  const siteLanguage: 'ar' | 'en' = isAr ? 'ar' : 'en';
  const switchToSiteLanguage = async () => {
    if (!preferences) return;
    try {
      await updatePreferences.mutateAsync({
        patient_id: patientId,
        format: preferences.format,
        times: preferences.times,
        language: siteLanguage,
      });
      toast.success(
        isAr ? 'تم تغيير لغة التذكيرات' : 'Reminder language changed',
        isAr
          ? 'ستصلك التذكيرات الجديدة بالعربية. وتبقى التذكيرات الحالية كما هي.'
          : 'New reminders will come in English. Reminders you already have stay as they are.'
      );
    } catch (err: unknown) {
      toast.error(isAr ? 'تعذر تغيير اللغة' : 'Could not change the language', getErrorMessage(err));
    }
  };

  const renderReminderItem = (item: ReminderItem) => {
    // Not sent yet: nothing to answer until it arrives.
    const reminder = item.status === 'pending' ? { ...item, actions: [] } : item;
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

  const emptyText = (tab: FilterTab) => {
    switch (tab) {
      case 'active':
        return isAr ? 'عمل رائع! لقد استجبت لجميع تذكيراتك.' : 'Great job! You have answered all your reminders.';
      case 'upcoming':
        return isAr ? 'لا توجد تذكيرات مجدولة حاليًا.' : 'No reminders are scheduled right now.';
      case 'history':
        return isAr ? 'لم تُجب على أي تذكير بعد.' : "You haven't answered any reminders yet.";
      case 'all':
      default:
        return isAr ? 'ليس لديك أي تذكيرات حتى الآن.' : "You don't have any reminders yet.";
    }
  };

  return (
    <div className="space-y-8 max-w-5xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'مركز التذكيرات' : 'Reminders Center'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'تذكيرات أدويتك ومواعيدك واستبيانات المتابعة، مع حماية خصوصيتك على شاشة القفل.'
              : 'Your medicine, appointment and check-in reminders, kept private on the lock screen.'}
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

      {/* What the reminders use now, so a saved preference shows here. */}
      {preferences && (
        <ScrollAnimation variant="fade-up" delay={100}>
          <section
            aria-labelledby="reminder-settings-title"
            className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 space-y-1"
          >
            <h2
              id="reminder-settings-title"
              className="flex items-center gap-2 text-xs font-semibold text-[var(--text-muted)]"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              {isAr ? 'إعدادات تذكيراتك' : 'Your reminder settings'}
            </h2>
            <p className="text-sm font-bold text-[var(--text-primary)]">
              {reminderFormatLabel(preferences.format, isAr)}
              {' · '}
              <span dir="ltr">{preferences.times.join(' · ')}</span>
              {' · '}
              {reminderLanguageLabel(preferences.language, isAr)}
            </p>
            <p className="text-[11px] text-[var(--text-secondary)]">
              {isAr
                ? 'تستخدم التذكيرات الجديدة هذه الإعدادات. تبقى التذكيرات الحالية بالشكل واللغة اللذين أُنشئت بهما، وتصل تذكيرات الأدوية في هذه الأوقات.'
                : 'New reminders use these settings. Reminders you already have keep the format and language they were made with, and medicine reminders arrive at these times.'}
            </p>
            {preferences.language !== siteLanguage && (
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <p className="text-[11px] font-semibold text-amber-800 dark:text-amber-300">
                  {isAr ? 'تصلك التذكيرات بالإنجليزية، لا بلغة الموقع.' : 'Your reminders come in Arabic, not in the website’s language.'}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={updatePreferences.isPending}
                  onClick={switchToSiteLanguage}
                  leftIcon={<Languages className="h-3.5 w-3.5" />}
                >
                  {isAr ? 'استلم التذكيرات الجديدة بالعربية' : 'Get new reminders in English'}
                </Button>
              </div>
            )}
          </section>
        </ScrollAnimation>
      )}

      {/* No reminders: the tab's own message below, in the page's language (the boundary's is English only).
          The list isn't wrapped in a fade-in: a list taller than ten screens would never appear. Each card fades in. */}
      <QueryBoundary
        query={remindersQuery}
        errorTitle={isAr ? 'فشل تحميل التذكيرات' : 'Failed to load reminders'}
        isEmpty={() => false}
      >
        {(data) => {
          const ordered = forPatient(data.items);
          const filtered = ordered.filter((reminder) => inTab(reminder, activeTab));
          // The phone preview opens on the newest reminder that has been sent.
          const activeSimReminder =
            selectedForSim ||
            ordered.find((r) => r.status === 'sent') ||
            ordered[0] ||
            null;

          return (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              {/* Reminders List (Left 7 cols) */}
              <div className="lg:col-span-7 space-y-6">
                {/* Tabs */}
                <div className="space-y-2">
                  <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as FilterTab)}>
                    <TabsList className="grid w-full grid-cols-4 max-w-md">
                      <TabsTrigger value="all">{isAr ? `الكل (${data.items.length})` : `All (${data.items.length})`}</TabsTrigger>
                      <TabsTrigger value="active">{isAr ? 'النشطة' : 'Active'}</TabsTrigger>
                      <TabsTrigger value="upcoming">{isAr ? 'القادمة' : 'Upcoming'}</TabsTrigger>
                      <TabsTrigger value="history">{isAr ? 'السابقة' : 'History'}</TabsTrigger>
                    </TabsList>
                  </Tabs>
                  {data.items.length >= REMINDERS_LIMIT && (
                    <p className="text-[11px] text-[var(--text-muted)]">
                      {isAr
                        ? `نعرض آخر ${REMINDERS_LIMIT} تذكيرًا.`
                        : `Showing your ${REMINDERS_LIMIT} most recent reminders.`}
                    </p>
                  )}
                </div>

                {filtered.length === 0 ? (
                  <EmptyState
                    icon={Bell}
                    title={isAr ? 'لا توجد تذكيرات' : 'No Reminders Found'}
                    description={emptyText(activeTab)}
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
    </div>
  );
};

export default RemindersCenterPage;
