import React from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQueries } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { useReminders } from '@/features/reminders/api/reminders.queries';
import type { ReminderItem } from '@/features/reminders/models/reminder';
import { followupsApi } from '../api/followups.service';
import { followupKeys } from '../api/followups.keys';

/** As on the Reminders page, so both share one request. */
const REMINDERS_LIMIT = 50;
/** The newest check-ins looked up (one M11 call each). A check-in stays open for 7 days, so the waiting ones are among them. */
const CHECKINS_LIMIT = 20;

interface CheckinRef {
  followupId: string;
  /** The text of its first reminder, which names the doctor and the visit day. */
  text: string;
}

/**
 * The patient's check-ins, newest first, each once (a check-in can get a second reminder). Follow-up reminders say
 * which check-in they are about (M9 source_id, contract 0.3).
 */
function checkinsFromReminders(items: ReminderItem[]): CheckinRef[] {
  const firstReminder = new Map<string, ReminderItem>();
  for (const reminder of items) {
    if (reminder.type !== 'followup' || !reminder.source_id) continue;
    const known = firstReminder.get(reminder.source_id);
    if (!known || reminder.scheduled_at < known.scheduled_at) firstReminder.set(reminder.source_id, reminder);
  }
  return [...firstReminder.values()]
    .sort((a, b) => b.scheduled_at.localeCompare(a.scheduled_at))
    .map((reminder) => ({ followupId: reminder.source_id as string, text: reminder.body_text }));
}

interface YourCheckinsProps {
  patientId: string;
}

/**
 * The Follow-ups page opened without a check-in's link (sidebar, dashboard): the check-ins waiting for the patient's
 * answer, each opened in one tap. Their status comes from M11.
 */
export const YourCheckins: React.FC<YourCheckinsProps> = ({ patientId }) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const reminders = useReminders({ patient_id: patientId, limit: REMINDERS_LIMIT });
  const refs = checkinsFromReminders(reminders.data?.items ?? []).slice(0, CHECKINS_LIMIT);
  const checkins = useQueries({
    queries: refs.map((ref) => ({
      queryKey: followupKeys.checkin({ followup_id: ref.followupId, patient_id: patientId }),
      queryFn: () => followupsApi.getFollowup({ followup_id: ref.followupId, patient_id: patientId }),
      staleTime: 1000 * 60 * 2,
    })),
  });

  const loading = reminders.isLoading || checkins.some((checkin) => checkin.isLoading);
  // An expired check-in answers 409 FOLLOWUP_EXPIRED, so it is simply left out.
  const waiting = refs.flatMap((ref, index) => {
    const checkin = checkins[index]?.data;
    return checkin?.status === 'pending' ? [{ ...ref, expiresAt: checkin.expires_at }] : [];
  });
  const lastAnswered = checkins[0]?.data?.status === 'answered';

  const answerBy = (iso: string) =>
    new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      timeZone: 'Africa/Cairo',
    }).format(new Date(iso));

  return (
    <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 sm:p-8 space-y-4 text-start">
      {loading ? (
        <p className="text-sm text-[var(--text-secondary)]">{isAr ? 'جارٍ البحث عن استبياناتك…' : 'Looking for your check-ins…'}</p>
      ) : reminders.isError ? (
        <p role="alert" className="text-sm text-rose-700 dark:text-rose-300 text-center">
          {isAr ? 'تعذر تحميل استبياناتك. حاول مرة أخرى لاحقًا.' : "Your check-ins couldn't be loaded. Please try again later."}
        </p>
      ) : waiting.length > 0 ? (
        <section aria-labelledby="waiting-checkins-title" className="space-y-3">
          <h2 id="waiting-checkins-title" className="text-sm font-bold text-[var(--text-primary)]">
            {isAr ? 'استبيانات بانتظار إجابتك' : 'Check-ins waiting for your answer'}
          </h2>
          <ul className="space-y-3">
            {waiting.map((checkin) => (
              <li
                key={checkin.followupId}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-4"
              >
                <div className="space-y-1 min-w-0">
                  <p dir="auto" className="text-sm font-semibold text-[var(--text-primary)]">
                    {checkin.text}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {isAr ? `أجب عنه قبل ${answerBy(checkin.expiresAt)}.` : `Please answer it by ${answerBy(checkin.expiresAt)}.`}
                  </p>
                </div>
                <Link
                  to={`/followups?followup_id=${encodeURIComponent(checkin.followupId)}`}
                  className="inline-flex shrink-0 min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2.5 text-xs font-semibold text-white shadow-xs transition-colors hover:bg-teal-500 focus-ring sm:text-sm"
                >
                  {isAr ? 'أجب الآن' : 'Answer now'}
                  <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <p className="text-sm font-semibold text-[var(--text-primary)] text-center">
          {lastAnswered
            ? isAr
              ? 'أرسلت إجاباتك على آخر استبيان متابعة. سيراجعها طبيبك.'
              : 'You have answered your last check-in. Your doctor will review it.'
            : isAr
              ? 'لا يوجد استبيان متابعة بانتظار إجابتك.'
              : 'No check-in is waiting for your answer.'}
        </p>
      )}
      <p className={`text-xs text-[var(--text-secondary)] ${waiting.length > 0 ? '' : 'text-center'}`}>
        {isAr
          ? 'بعد كل زيارة يصلك استبيان قصير عن حالتك. يظهر هنا وفي تذكيراتك.'
          : 'After each visit you get a short check-in about how you feel. It shows here and in your reminders.'}
      </p>
    </div>
  );
};
