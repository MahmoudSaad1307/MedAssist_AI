import React from 'react';
import { useTranslation } from 'react-i18next';
import { reminderStatusLabel } from '../models/reminder-labels';
import type { ReminderItem } from '../models/reminder';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { ReminderActions } from './ReminderActions';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';
import { Volume2, Clock } from 'lucide-react';

interface ReminderAudioCardProps {
  reminder: ReminderItem;
  patientId: string;
}

export const ReminderAudioCard: React.FC<ReminderAudioCardProps> = ({
  reminder,
  patientId,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  const audioUrl = reminder.audio?.url || 'https://example.local/audio/reminder.mp3';
  const transcript = reminder.audio?.transcript || reminder.body_text;

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 shadow-2xs hover:border-teal-500/40 transition text-start space-y-4">
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <StatusBadge status={reminder.status} label={reminderStatusLabel(reminder.status, isAr)} />
          <span className="flex items-center gap-1 text-[11px] font-bold text-teal-700 dark:text-teal-400">
            <Volume2 className="h-3.5 w-3.5" />
            <span>{isAr ? 'تذكير صوتي' : 'Audio Reminder'}</span>
          </span>
        </div>
        <span className="flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)]">
          <Clock className="h-3.5 w-3.5" />
          <span><span className="font-mono">{formatTime(reminder.scheduled_at)}</span> {isAr ? '(بتوقيت القاهرة)' : '(Cairo)'}</span>
        </span>
      </div>

      {/* Title & Body */}
      <div className="space-y-1">
        <h3 dir="auto" className="text-sm font-bold text-[var(--text-primary)]">
          {reminder.title}
        </h3>
        <p dir="auto" className="text-xs text-[var(--text-secondary)]">
          {reminder.body_text}
        </p>
      </div>

      {/* Audio Player and Visible Transcript */}
      <div className="space-y-3 rounded-xl bg-[var(--surface-subtle)] p-3 border border-[var(--border-subtle)]">
        <AudioPlayer src={audioUrl} transcript={transcript} title={reminder.title} />
        <TranscriptView
          transcript={formatBilingualMedicineTranscript(transcript)}
          title={isAr ? 'النص المكتوب للصوت' : 'Narration Transcript'}
        />
      </div>

      {/* Actions */}
      {reminder.actions.length > 0 && (
        <div className="pt-2 border-t border-[var(--border-subtle)]">
          <ReminderActions
            reminderId={reminder.reminder_id}
            patientId={patientId}
            actions={reminder.actions}
            checkinId={reminder.type === 'followup' ? reminder.source_id : null}
            size="md"
          />
        </div>
      )}
    </div>
  );
};
