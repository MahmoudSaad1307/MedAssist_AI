import React from 'react';
import type { ReminderItem } from '../models/reminder';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { ReminderActions } from './ReminderActions';
import { Clock } from 'lucide-react';

interface ReminderTextCardProps {
  reminder: ReminderItem;
  patientId: string;
}

export const ReminderTextCard: React.FC<ReminderTextCardProps> = ({
  reminder,
  patientId,
}) => {
  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  return (
    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 shadow-2xs hover:border-teal-500/30 transition text-start">
      <div className="space-y-1.5 flex-1 min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={reminder.status} />
          <span className="flex items-center gap-1 text-[11px] font-mono text-[var(--text-muted)]">
            <Clock className="h-3 w-3" />
            <span>{formatTime(reminder.scheduled_at)} (Cairo)</span>
          </span>
          <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">
            {reminder.type}
          </span>
        </div>

        <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
          {reminder.title}
        </h3>
        <p className="text-xs text-[var(--text-secondary)] line-clamp-2">
          {reminder.body_text}
        </p>
      </div>

      <div className="shrink-0">
        <ReminderActions
          reminderId={reminder.reminder_id}
          patientId={patientId}
          actions={reminder.actions}
          size="sm"
        />
      </div>
    </div>
  );
};

