import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { ReminderAction, SnoozeMinutes } from '../models/reminder';
import { Button } from '@/shared/ui/Button';
import { Check, Clock, X, CheckCheck, ClipboardCheck } from 'lucide-react';
import { useAckReminder } from '../api/reminders.queries';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';

interface ReminderActionsProps {
  reminderId: string;
  patientId: string;
  actions: ReminderAction[];
  size?: 'sm' | 'md' | 'lg';
  isFullWidth?: boolean;
  /** A follow-up reminder's check-in (M9 source_id): adds a link that opens it. */
  checkinId?: string | null;
}

// The look of the shared Button (primary), for a link: a button inside a link isn't valid HTML.
const LINK_BUTTON =
  'inline-flex items-center justify-center font-semibold rounded-lg transition-colors focus-ring bg-teal-600 text-white shadow-xs hover:bg-teal-500 active:bg-teal-700';
const LINK_SIZES = {
  sm: 'text-xs px-3 py-1.5 h-8 gap-1.5',
  md: 'text-xs sm:text-sm px-4 py-2.5 min-h-[44px] gap-2',
};

export const ReminderActions: React.FC<ReminderActionsProps> = ({
  reminderId,
  patientId,
  actions,
  size = 'md',
  isFullWidth = false,
  checkinId = null,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [showSnoozePicker, setShowSnoozePicker] = useState(false);
  const ackMutation = useAckReminder();
  const { toast } = useToast();

  if (!actions || actions.length === 0) {
    return null;
  }

  const handleAction = async (action: ReminderAction, snoozeMins?: SnoozeMinutes) => {
    setShowSnoozePicker(false);
    try {
      await ackMutation.mutateAsync({
        reminder_id: reminderId,
        patient_id: patientId,
        action,
        snooze_minutes: action === 'snooze' ? snoozeMins || 15 : null,
      });

      if (action === 'taken') {
        toast.success(
          isAr ? 'تم التسجيل' : 'Recorded',
          isAr ? 'تم تسجيل تناول الدواء.' : 'Medication marked as taken.'
        );
      } else if (action === 'snooze') {
        toast.info(
          isAr ? 'تم التأجيل' : 'Snoozed',
          isAr
            ? `تم تأجيل التذكير ${snoozeMins || 15} دقيقة.`
            : `Reminder snoozed for ${snoozeMins || 15} minutes.`
        );
      } else if (action === 'dismiss') {
        toast.info(
          isAr ? 'تم التجاهل' : 'Dismissed',
          isAr ? 'تم تجاهل التذكير.' : 'Reminder has been dismissed.'
        );
      } else if (action === 'confirm') {
        toast.success(
          isAr ? 'تم التأكيد' : 'Confirmed',
          isAr ? 'تم تأكيد تذكير الموعد.' : 'Appointment reminder confirmed.'
        );
      }
    } catch (err: unknown) {
      toast.error(isAr ? 'تعذر تنفيذ الإجراء' : 'Action Failed', getErrorMessage(err));
    }
  };

  const buttonSize = size === 'lg' ? 'md' : size;

  return (
    <div className="space-y-2">
      <div className={`flex flex-wrap items-center gap-2 ${isFullWidth ? 'w-full' : ''}`}>
        {checkinId && (
          <Link
            to={`/followups?followup_id=${encodeURIComponent(checkinId)}`}
            className={`${LINK_BUTTON} ${LINK_SIZES[buttonSize]} ${isFullWidth ? 'flex-1' : ''}`}
          >
            <ClipboardCheck className="h-4 w-4" aria-hidden="true" />
            {isAr ? 'أجب عن الاستبيان' : 'Answer the check-in'}
          </Link>
        )}

        {actions.includes('taken') && (
          <Button
            type="button"
            variant="primary"
            size={buttonSize}
            isLoading={ackMutation.isPending}
            onClick={() => handleAction('taken')}
            leftIcon={<Check className="h-4 w-4" />}
            className={`bg-emerald-600 hover:bg-emerald-500 active:bg-emerald-700 dark:bg-emerald-600 dark:hover:bg-emerald-500 ${isFullWidth ? 'flex-1' : ''}`}
          >
            {isAr ? 'تم تناوله' : 'Taken'}
          </Button>
        )}

        {actions.includes('confirm') && (
          <Button
            type="button"
            variant="primary"
            size={buttonSize}
            isLoading={ackMutation.isPending}
            onClick={() => handleAction('confirm')}
            leftIcon={<CheckCheck className="h-4 w-4" />}
            className={isFullWidth ? 'flex-1' : ''}
          >
            {isAr ? 'تأكيد' : 'Confirm'}
          </Button>
        )}

        {actions.includes('snooze') && (
          <div className="relative inline-block">
            <Button
              type="button"
              variant="outline"
              size={buttonSize}
              isLoading={ackMutation.isPending}
              onClick={() => setShowSnoozePicker((prev) => !prev)}
              leftIcon={<Clock className="h-4 w-4" />}
            >
              {isAr ? 'تأجيل' : 'Snooze'}
            </Button>

            {/* Snooze Minutes Dropdown */}
            {showSnoozePicker && (
              <div className="absolute start-0 bottom-full mb-1 z-20 flex gap-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-overlay)] p-1.5 shadow-lg backdrop-blur-md">
                {([5, 10, 15, 30, 60] as SnoozeMinutes[]).map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => handleAction('snooze', mins)}
                    className="rounded-lg px-2.5 py-1 text-xs font-semibold text-[var(--text-primary)] hover:bg-teal-500/10 hover:text-teal-700 dark:hover:text-teal-300 focus-ring cursor-pointer"
                  >
                    {isAr ? `${mins} د` : `${mins}m`}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {actions.includes('dismiss') && (
          <Button
            type="button"
            variant="ghost"
            size={buttonSize}
            isLoading={ackMutation.isPending}
            onClick={() => handleAction('dismiss')}
            leftIcon={<X className="h-4 w-4" />}
          >
            {isAr ? 'تجاهل' : 'Dismiss'}
          </Button>
        )}
      </div>
    </div>
  );
};
