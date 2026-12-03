import React from 'react';
import type { ReminderFormat } from '../models/reminder';
import { MessageSquare, LayoutTemplate, Volume2, Check } from 'lucide-react';

interface FormatCardProps {
  format: ReminderFormat;
  title: string;
  description: string;
  isSelected: boolean;
  onSelect: (format: ReminderFormat) => void;
}

export const FormatCard: React.FC<FormatCardProps> = ({
  format,
  title,
  description,
  isSelected,
  onSelect,
}) => {
  const getIcon = () => {
    switch (format) {
      case 'text':
        return <MessageSquare className="h-6 w-6" />;
      case 'visual':
        return <LayoutTemplate className="h-6 w-6" />;
      case 'audio':
        return <Volume2 className="h-6 w-6" />;
    }
  };

  return (
    <button
      type="button"
      aria-pressed={isSelected}
      onClick={() => onSelect(format)}
      className={`relative flex flex-col items-start p-5 rounded-2xl border text-start transition focus-ring cursor-pointer ${
        isSelected
          ? 'border-teal-600 bg-teal-500/10 shadow-sm ring-2 ring-teal-500/30'
          : 'border-[var(--border-default)] bg-[var(--surface-card)] hover:border-teal-500/40 hover:bg-[var(--surface-subtle)]'
      }`}
    >
      {isSelected && (
        <span className="absolute top-4 end-4 flex h-6 w-6 items-center justify-center rounded-full bg-teal-600 text-white shadow-xs">
          <Check className="h-3.5 w-3.5" />
        </span>
      )}

      <div
        className={`flex h-12 w-12 items-center justify-center rounded-xl mb-3 ${
          isSelected
            ? 'bg-teal-600 text-white'
            : 'bg-[var(--surface-subtle)] text-[var(--text-secondary)]'
        }`}
      >
        {getIcon()}
      </div>

      <h3 className="text-sm font-bold text-[var(--text-primary)]">{title}</h3>
      <p className="text-xs text-[var(--text-secondary)] mt-1">{description}</p>
    </button>
  );
};

