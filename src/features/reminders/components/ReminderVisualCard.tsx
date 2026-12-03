import React from 'react';
import { useTranslation } from 'react-i18next';
import { reminderStatusLabel } from '../models/reminder-labels';
import type { ReminderItem, ReminderIcon } from '../models/reminder';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { ReminderActions } from './ReminderActions';
import { Pill, Calendar, HeartPulse, ClipboardList, Clock } from 'lucide-react';

interface ReminderVisualCardProps {
  reminder: ReminderItem;
  patientId: string;
}

export const ReminderVisualCard: React.FC<ReminderVisualCardProps> = ({
  reminder,
  patientId,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const renderIcon = (icon: ReminderIcon) => {
    switch (icon) {
      case 'pill':
        return <Pill className="h-10 w-10 text-teal-600 dark:text-teal-400" />;
      case 'heart':
        return <HeartPulse className="h-10 w-10 text-rose-600 dark:text-rose-400" />;
      case 'calendar':
        return <Calendar className="h-10 w-10 text-blue-600 dark:text-blue-400" />;
      case 'clipboard':
        return <ClipboardList className="h-10 w-10 text-amber-600 dark:text-amber-400" />;
      default:
        return <Pill className="h-10 w-10 text-teal-600 dark:text-teal-400" />;
    }
  };

  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  return (
    <div className="flex flex-col rounded-2xl border-2 border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-sm hover:border-teal-500/50 transition text-start space-y-5">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <StatusBadge status={reminder.status} label={reminderStatusLabel(reminder.status, isAr)} />
        <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
          <Clock className="h-3.5 w-3.5" />
          <span><span className="font-mono">{formatTime(reminder.scheduled_at)}</span> {isAr ? '(بتوقيت القاهرة)' : '(Cairo)'}</span>
        </span>
      </div>

      {/* Visual Content: Big Icon and Big Typography */}
      <div className="flex items-center gap-4">
        <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-[var(--surface-subtle)] border border-[var(--border-subtle)] shadow-2xs">
          {renderIcon(reminder.icon)}
        </div>
        <div className="space-y-1 min-w-0">
          <h3 dir="auto" className="text-base sm:text-lg font-bold text-[var(--text-primary)] leading-snug">
            {reminder.title}
          </h3>
          <p dir="auto" className="text-sm text-[var(--text-secondary)] font-medium">
            {reminder.body_text}
          </p>
        </div>
      </div>

      {/* Actions: Big Touch Targets */}
      {reminder.actions.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <ReminderActions
            reminderId={reminder.reminder_id}
            patientId={patientId}
            actions={reminder.actions}
            checkinId={reminder.type === 'followup' ? reminder.source_id : null}
            size="lg"
            isFullWidth
          />
        </div>
      )}
    </div>
  );
};

