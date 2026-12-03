import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Plus, X, Clock, AlertCircle } from 'lucide-react';
import { Button } from '@/shared/ui/Button';

interface TimeChipPickerProps {
  times: string[];
  onChange: (times: string[]) => void;
  maxTimes?: number;
}

export const TimeChipPicker: React.FC<TimeChipPickerProps> = ({
  times,
  onChange,
  maxTimes = 6,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [newTime, setNewTime] = useState('08:00');
  const [error, setError] = useState<string | null>(null);

  const presets = ['08:00', '12:00', '14:00', '18:00', '20:00', '22:00'];

  const handleAddTime = (timeToAdd: string) => {
    setError(null);
    if (times.includes(timeToAdd)) {
      setError(isAr ? `الوقت ${timeToAdd} مضاف بالفعل.` : `Time ${timeToAdd} is already added.`);
      return;
    }
    if (times.length >= maxTimes) {
      setError(isAr ? `وصلت إلى الحد الأقصى: ${maxTimes} أوقات.` : `Maximum limit of ${maxTimes} times reached.`);
      return;
    }

    const updated = [...times, timeToAdd].sort();
    onChange(updated);
  };

  const handleRemoveTime = (timeToRemove: string) => {
    setError(null);
    if (times.length <= 1) {
      setError(isAr ? 'يجب الإبقاء على وقت تذكير واحد على الأقل.' : 'You must keep at least 1 reminder time.');
      return;
    }
    const updated = times.filter((t) => t !== timeToRemove);
    onChange(updated);
  };

  return (
    <div className="space-y-3 text-start">
      <div className="flex items-center justify-between">
        <label htmlFor="custom-time-input" className="text-xs font-semibold text-[var(--text-primary)]">
          {isAr ? `أوقات التذكير (${times.length}/${maxTimes})` : `Scheduled Alert Times (${times.length}/${maxTimes})`}
        </label>
        <span className="text-[11px] text-[var(--text-muted)]">
          {isAr ? `من 1 إلى ${maxTimes} أوقات في اليوم` : `1 to ${maxTimes} alert times per day`}
        </span>
      </div>

      {/* Active Time Chips */}
      <div className="flex flex-wrap gap-2 min-h-10 items-center p-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)]">
        {times.length === 0 ? (
          <span className="text-xs text-[var(--text-muted)] italic px-2">
            {isAr ? 'لم تختر أي وقت بعد' : 'No times selected yet'}
          </span>
        ) : (
          times.map((t) => (
            <span
              key={t}
              className="inline-flex items-center gap-1.5 rounded-lg border border-teal-500/30 bg-teal-500/10 px-2.5 py-1 text-xs font-semibold text-teal-800 dark:text-teal-300"
            >
              <Clock className="h-3 w-3" />
              <span>{t}</span>
              <button
                type="button"
                onClick={() => handleRemoveTime(t)}
                className="ms-1 rounded-sm p-0.5 text-teal-600 hover:bg-teal-500/20 focus-ring"
                aria-label={isAr ? `حذف وقت التذكير ${t}` : `Remove alert time ${t}`}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))
        )}
      </div>

      {/* Add Custom Time or Preset */}
      <div className="flex flex-wrap items-center gap-2">
        <input
          id="custom-time-input"
          type="time"
          value={newTime}
          onChange={(e) => setNewTime(e.target.value)}
          aria-label={isAr ? 'اختر وقت تذكير' : 'Select custom alert time'}
          className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] focus-ring"
        />
        <Button
          type="button"
          variant="secondary"
          size="sm"
          onClick={() => handleAddTime(newTime)}
          disabled={times.length >= maxTimes}
          leftIcon={<Plus className="h-3.5 w-3.5" />}
        >
          {isAr ? 'إضافة وقت' : 'Add Time'}
        </Button>

        {/* Quick presets */}
        <div className="flex flex-wrap gap-1 ms-auto">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              disabled={times.includes(preset) || times.length >= maxTimes}
              onClick={() => handleAddTime(preset)}
              className="rounded-md border border-[var(--border-default)] bg-[var(--surface-card)] px-2 py-1 text-[11px] font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] disabled:opacity-40 disabled:cursor-not-allowed focus-ring"
            >
              +{preset}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};

