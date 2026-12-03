import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore } from '@/dev/dev-store';
import {
  useReminderPreferences,
  useUpdateReminderPreferences,
} from '../api/reminders.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { FormatCard } from '../components/FormatCard';
import { TimeChipPicker } from '../components/TimeChipPicker';
import { FormatPreview } from '../components/FormatPreview';
import { Button } from '@/shared/ui/Button';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import { ArrowLeft, Bell, Save, Globe } from 'lucide-react';
import { Link } from 'react-router-dom';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import { reminderLanguageLabel } from '../models/reminder-labels';
import type { ReminderFormat } from '../models/reminder';

const ReminderPreferencesPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  // Reminders come in the website's language: saving switches new reminders to it.
  const siteLanguage: 'ar' | 'en' = isAr ? 'ar' : 'en';
  const { role } = useDevStore();
  const patientId = role === 'patient' ? 'pat_001' : 'pat_001';
  const { toast } = useToast();

  const preferencesQuery = useReminderPreferences(patientId);
  const updateMutation = useUpdateReminderPreferences();

  // Local form state
  const [format, setFormat] = useState<ReminderFormat>('visual');
  const [times, setTimes] = useState<string[]>(['08:00', '20:00']);
  const savedLanguage = preferencesQuery.data?.language;

  // Fill the form from the saved preferences once. A later background refresh (coming back to the browser tab after a
  // while) must not wipe choices the patient hasn't saved yet.
  const [filled, setFilled] = useState(false);
  useEffect(() => {
    if (preferencesQuery.data && !filled) {
      setFormat(preferencesQuery.data.format);
      setTimes(preferencesQuery.data.times);
      setFilled(true);
    }
  }, [preferencesQuery.data, filled]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      await updateMutation.mutateAsync({
        patient_id: patientId,
        format,
        times,
        language: siteLanguage,
      });

      toast.success(
        isAr ? 'تم حفظ التفضيلات' : 'Preferences Saved',
        isAr
          ? 'ستصلك التذكيرات الجديدة بالعربية، بالشكل والأوقات التي اخترتها. وتبقى التذكيرات الحالية كما هي.'
          : 'New reminders will come in English, in the format and at the times you chose. Reminders you already have stay as they are.'
      );
    } catch (err: unknown) {
      toast.error(isAr ? 'تعذر حفظ التفضيلات' : 'Save Failed', getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex items-center gap-3 border-b border-[var(--border-default)] pb-4">
        <Link
          to="/reminders"
          className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring"
          aria-label={isAr ? 'العودة إلى التذكيرات' : 'Back to reminders'}
        >
          <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'تفضيلات التذكيرات' : 'Reminder Preferences'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'اختر شكل التذكيرات وأوقاتها. تصلك التذكيرات بلغة الموقع.'
              : 'Choose how your reminders look and when they come. They come in the website’s language.'}
          </p>
        </div>
      </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={150}>
      <QueryBoundary
        query={preferencesQuery}
        errorTitle={isAr ? 'تعذر تحميل التفضيلات' : 'Preferences Unavailable'}
      >
        {() => (
          <form onSubmit={handleSave} className="space-y-8 text-start">
            {/* Format Selector: 3 large selectable cards */}
            <div className="space-y-3">
              <div className="flex items-center gap-2">
                <Bell className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <h2 className="text-sm font-bold text-[var(--text-primary)]">
                  {isAr ? 'تنسيق العرض المفضل' : 'Preferred Presentation Format'}
                </h2>
              </div>
              <p className="text-xs text-[var(--text-secondary)]">
                {isAr
                  ? 'اختر طريقة ظهور التنبيهات عبر أجهزتك المتصلة'
                  : 'Choose how reminders should appear across your connected devices'}
              </p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-1">
                <ScrollAnimation variant="fade-up" delay={0}>
                  <FormatCard
                    format="text"
                    title={isAr ? 'بطاقة نصية' : 'Text Card'}
                    description={
                      isAr
                        ? 'تصميم نظيف وموجز، مثالي للقراءة السريعة والإشعارات القياسية.'
                        : 'Clean and compact layout. Ideal for quick reading and standard notifications.'
                    }
                    isSelected={format === 'text'}
                    onSelect={setFormat}
                  />
                </ScrollAnimation>
                <ScrollAnimation variant="fade-up" delay={100}>
                  <FormatCard
                    format="visual"
                    title={isAr ? 'بطاقة بصرية' : 'Visual Card'}
                    description={
                      isAr
                        ? 'أيقونات عالية التباين ونصوص كبيرة مع مساحات لمس واضحة لسهولة الاستخدام.'
                        : 'High-contrast icons and large text with prominent touch targets for easy interaction.'
                    }
                    isSelected={format === 'visual'}
                    onSelect={setFormat}
                  />
                </ScrollAnimation>
                <ScrollAnimation variant="fade-up" delay={200}>
                  <FormatCard
                    format="audio"
                    title={isAr ? 'تسجيل صوتي' : 'Audio Voice'}
                    description={
                      isAr
                        ? 'تذكيرات منطوقة مع مشغل صوتي متكامل وتفريغ نصي مصاحب.'
                        : 'Spoken reminders with full audio player and companion text transcript.'
                    }
                    isSelected={format === 'audio'}
                    onSelect={setFormat}
                  />
                </ScrollAnimation>
              </div>
            </div>

            {/* Time Chips Picker & Language */}
            <ScrollAnimation variant="fade-up" delay={200}>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-2xs">
                {/* Scheduled Times */}
                <TimeChipPicker times={times} onChange={setTimes} maxTimes={6} />

                {/* Reminder language: the website's, with no separate choice */}
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <Globe className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
                    <span>{isAr ? 'لغة التذكيرات' : 'Reminder language'}</span>
                  </span>
                  <p className="text-sm font-bold text-[var(--text-primary)]">
                    {reminderLanguageLabel(siteLanguage, isAr)}
                  </p>
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    {savedLanguage && savedLanguage !== siteLanguage
                      ? isAr
                        ? 'تصلك التذكيرات الآن بالإنجليزية. احفظ لتصلك التذكيرات الجديدة بالعربية، لغة الموقع.'
                        : 'Your reminders come in Arabic now. Save to get new ones in English, the website’s language.'
                      : isAr
                        ? 'تصلك التذكيرات بلغة الموقع. لتصلك بالإنجليزية، غيّر لغة الموقع إلى الإنجليزية ثم احفظ.'
                        : 'Reminders come in the website’s language. To get them in Arabic, switch the website to Arabic, then save.'}
                  </p>
                </div>
              </div>
            </ScrollAnimation>

            {/* Live Preview Section */}
            <ScrollAnimation variant="zoom-in" delay={300}>
              <FormatPreview format={format} />
            </ScrollAnimation>

            {/* Save Button */}
            <div className="flex items-center justify-end pt-4 border-t border-[var(--border-default)]">
              <Button
                type="submit"
                variant="primary"
                isLoading={updateMutation.isPending}
                leftIcon={<Save className="h-4 w-4" />}
              >
                {t('actions.save')}
              </Button>
            </div>
          </form>
        )}
      </QueryBoundary>
      </ScrollAnimation>
    </div>
  );
};

export default ReminderPreferencesPage;
