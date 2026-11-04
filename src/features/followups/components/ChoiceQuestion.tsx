import React from 'react';
import type { QuestionChoice } from '../models/followup';
import { Smile, Meh, Frown, CheckCircle } from 'lucide-react';

interface ChoiceQuestionProps {
  questionText: string;
  choices: QuestionChoice[];
  selectedValue: string | null;
  onSelect: (value: string) => void;
}

export const ChoiceQuestion: React.FC<ChoiceQuestionProps> = ({
  questionText,
  choices,
  selectedValue,
  onSelect,
}) => {
  const getChoiceIcon = (val: string) => {
    switch (val) {
      case 'better':
        return <Smile className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />;
      case 'same':
        return <Meh className="h-6 w-6 text-amber-600 dark:text-amber-400" />;
      case 'worse':
        return <Frown className="h-6 w-6 text-rose-600 dark:text-rose-400" />;
      default:
        return <CheckCircle className="h-6 w-6 text-teal-600 dark:text-teal-400" />;
    }
  };

  return (
    <div className="space-y-6 text-start">
      <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
        {questionText}
      </h2>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
        {choices.map((choice) => {
          const isSelected = selectedValue === choice.value;

          return (
            <button
              key={choice.value}
              type="button"
              onClick={() => onSelect(choice.value)}
              className={`flex flex-col items-center justify-center gap-3 p-6 rounded-2xl border text-center transition focus-ring cursor-pointer min-h-[120px] ${
                isSelected
                  ? 'border-teal-600 bg-teal-500/10 shadow-sm ring-2 ring-teal-500/40 font-bold'
                  : 'border-[var(--border-default)] bg-[var(--surface-card)] hover:border-teal-500/50 hover:bg-[var(--surface-subtle)]'
              }`}
            >
              <div
                className={`flex h-12 w-12 items-center justify-center rounded-xl transition ${
                  isSelected ? 'bg-teal-500/20' : 'bg-[var(--surface-subtle)]'
                }`}
              >
                {getChoiceIcon(choice.value)}
              </div>
              <span className="text-sm font-bold text-[var(--text-primary)]">
                {choice.label}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
};

