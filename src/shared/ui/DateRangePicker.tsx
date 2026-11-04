import React from 'react';
import { Calendar as CalendarIcon, Sparkles } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

export interface DateRangeValue {
  date_from: string; // YYYY-MM-DD
  date_to: string;   // YYYY-MM-DD
  time_of_day?: 'morning' | 'afternoon' | 'evening' | 'any';
}

interface DateRangePickerProps {
  value: DateRangeValue;
  onChange: (value: DateRangeValue) => void;
  minDate?: string;
  maxDays?: number; // Contract specifies max 14 days
  className?: string;
  error?: string;
}

export const DateRangePicker: React.FC<DateRangePickerProps> = ({
  value,
  onChange,
  maxDays = 14,
  className,
  error,
}) => {
  // Preset Quick Chips
  const handlePreset = (type: 'next_week_morning' | 'tomorrow_afternoon' | 'this_weekend') => {
    const today = new Date();
    const formatDate = (d: Date) => d.toISOString().split('T')[0]!;

    if (type === 'next_week_morning') {
      const dayOfWeek = today.getDay(); // 0 is Sunday
      const daysUntilNextMonday = ((1 - dayOfWeek + 7) % 7) || 7;
      const nextMon = new Date(today);
      nextMon.setDate(today.getDate() + daysUntilNextMonday);

      const nextSun = new Date(nextMon);
      nextSun.setDate(nextMon.getDate() + 6);

      onChange({
        date_from: formatDate(nextMon),
        date_to: formatDate(nextSun),
        time_of_day: 'morning',
      });
    } else if (type === 'tomorrow_afternoon') {
      const tomorrow = new Date(today);
      tomorrow.setDate(today.getDate() + 1);

      const endDay = new Date(tomorrow);
      endDay.setDate(tomorrow.getDate() + 3);

      onChange({
        date_from: formatDate(tomorrow),
        date_to: formatDate(endDay),
        time_of_day: 'afternoon',
      });
    } else if (type === 'this_weekend') {
      const friday = new Date(today);
      const daysUntilFriday = ((5 - today.getDay() + 7) % 7);
      friday.setDate(today.getDate() + daysUntilFriday);

      const saturday = new Date(friday);
      saturday.setDate(friday.getDate() + 1);

      onChange({
        date_from: formatDate(friday),
        date_to: formatDate(saturday),
        time_of_day: 'any',
      });
    }
  };

  return (
    <div className={cn('space-y-3', className)}>
      {/* Quick Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-[var(--text-muted)] font-medium flex items-center gap-1 me-1">
          <Sparkles className="h-3 w-3 text-teal-600 dark:text-teal-400" />
          Quick ranges:
        </span>
        <button
          type="button"
          onClick={() => handlePreset('next_week_morning')}
          className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 focus-ring transition"
        >
          Next week morning
        </button>
        <button
          type="button"
          onClick={() => handlePreset('tomorrow_afternoon')}
          className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 focus-ring transition"
        >
          Tomorrow afternoon
        </button>
        <button
          type="button"
          onClick={() => handlePreset('this_weekend')}
          className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1 text-xs text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 focus-ring transition"
        >
          This weekend
        </button>
      </div>

      {/* Date Inputs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <label htmlFor="date-from-input" className="block text-xs font-semibold text-[var(--text-primary)]">
            Start Date (From)
          </label>
          <div className="relative flex items-center">
            <CalendarIcon className="pointer-events-none absolute start-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              id="date-from-input"
              type="date"
              value={value.date_from}
              onChange={(e) => onChange({ ...value, date_from: e.target.value })}
              className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] ps-9 pe-3 py-2 text-xs sm:text-sm text-[var(--text-primary)] focus-ring"
            />
          </div>
        </div>

        <div className="space-y-1">
          <label htmlFor="date-to-input" className="block text-xs font-semibold text-[var(--text-primary)]">
            End Date (To - max {maxDays} days)
          </label>
          <div className="relative flex items-center">
            <CalendarIcon className="pointer-events-none absolute start-3 h-4 w-4 text-[var(--text-muted)]" />
            <input
              id="date-to-input"
              type="date"
              value={value.date_to}
              onChange={(e) => onChange({ ...value, date_to: e.target.value })}
              className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] ps-9 pe-3 py-2 text-xs sm:text-sm text-[var(--text-primary)] focus-ring"
            />
          </div>
        </div>
      </div>

      {error && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
          {error}
        </p>
      )}
    </div>
  );
};

