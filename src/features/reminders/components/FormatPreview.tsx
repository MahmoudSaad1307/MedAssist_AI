import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ReminderFormat } from '../models/reminder';
import { Pill, Volume2, CheckCircle2, Clock } from 'lucide-react';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';

interface FormatPreviewProps {
  format: ReminderFormat;
}

export const FormatPreview: React.FC<FormatPreviewProps> = ({ format }) => {
  // Reminders come in the website's language, so the sample one does too.
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const formatName = {
    text: isAr ? 'بطاقة نصية' : 'Text card',
    visual: isAr ? 'بطاقة بصرية' : 'Visual card',
    audio: isAr ? 'صوتي' : 'Audio',
  }[format];

  const sampleData = {
    title: isAr ? 'موعد جرعة المساء' : 'Evening Medication Due',
    body: isAr
      ? 'تناول قرص Metformin HCl بجرعة 500 مليجرام مع الماء'
      : 'Take Metformin HCl 500 mg with water',
    transcript: isAr
      ? 'حان الآن موعد جرعتك المسائية. يرجى تناول قرص Metformin HCl بجرعة 500 مليجرام مع كوب من الماء.'
      : 'It is time for your evening medication. Take Metformin HCl 500 mg with water.',
  };

  return (
    <div className="space-y-3 text-start">
      <div className="flex items-center justify-between">
        <h4 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {isAr ? 'معاينة الشكل' : 'Live Format Preview'}
        </h4>
        <span className="rounded-full bg-teal-500/10 px-2 py-0.5 text-[11px] font-semibold text-teal-800 dark:text-teal-300">
          {isAr ? 'الشكل: ' : 'Format: '}
          {formatName ?? format}
        </span>
      </div>

      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
        {format === 'text' && (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-[var(--text-primary)]">
                {sampleData.title}
              </span>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">20:00</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">{sampleData.body}</p>
            <div className="flex gap-2 pt-2">
              <span className="rounded-md bg-teal-600 px-3 py-1 text-[11px] font-semibold text-white">
                {isAr ? 'تم التناول' : 'Taken'}
              </span>
              <span className="rounded-md border border-[var(--border-default)] px-3 py-1 text-[11px] font-medium text-[var(--text-secondary)]">
                {isAr ? 'تأجيل 15 دقيقة' : 'Snooze'}
              </span>
            </div>
          </div>
        )}

        {format === 'visual' && (
          <div className="rounded-2xl border-2 border-teal-500/40 bg-[var(--surface-card)] p-6 text-center space-y-4 shadow-sm">
            <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-teal-500/20 text-teal-700 dark:text-teal-300">
              <Pill className="h-8 w-8" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-bold text-[var(--text-primary)]">
                {sampleData.title}
              </h3>
              <p className="text-sm font-medium text-[var(--text-secondary)]">
                {sampleData.body}
              </p>
            </div>
            <div className="grid grid-cols-2 gap-3 pt-2">
              <button
                type="button"
                className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600 py-3 text-sm font-bold text-white shadow-xs"
              >
                <CheckCircle2 className="h-4 w-4" />
                <span>{isAr ? 'أخذت الدواء' : 'Taken'}</span>
              </button>
              <button
                type="button"
                className="flex items-center justify-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] py-3 text-sm font-semibold text-[var(--text-secondary)]"
              >
                <Clock className="h-4 w-4" />
                <span>{isAr ? 'تأجيل' : 'Snooze'}</span>
              </button>
            </div>
          </div>
        )}

        {format === 'audio' && (
          <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-bold text-teal-700 dark:text-teal-300">
                <Volume2 className="h-4 w-4" />
                <span>{sampleData.title}</span>
              </div>
              <span className="rounded-md bg-teal-500/10 px-2 py-0.5 text-[11px] font-semibold text-teal-700 dark:text-teal-300">
                {isAr ? 'معاينة صوتية (TTS)' : 'Audio Preview (TTS)'}
              </span>
            </div>
            <TranscriptView
              transcript={formatBilingualMedicineTranscript(sampleData.transcript)}
              title={isAr ? 'النص المكتوب للصوت' : 'Narration Transcript'}
            />
          </div>
        )}
      </div>
    </div>
  );
};

