import React from 'react';
import { Check, X } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

export interface StepItem {
  id: string | number;
  title: string;
  description?: string;
  status?: 'upcoming' | 'current' | 'complete' | 'error';
}

interface StepperProps {
  steps: StepItem[];
  currentStepIndex: number;
  onStepClick?: (index: number) => void;
  className?: string;
}

export const Stepper: React.FC<StepperProps> = ({
  steps,
  currentStepIndex,
  onStepClick,
  className,
}) => {
  return (
    <nav aria-label="Progress" className={cn('w-full', className)}>
      <ol className="flex items-center w-full">
        {steps.map((step, index) => {
          const isComplete = index < currentStepIndex || step.status === 'complete';
          const isCurrent = index === currentStepIndex || step.status === 'current';
          const isError = step.status === 'error';
          const isUpcoming = !isComplete && !isCurrent && !isError;

          const isClickable = onStepClick && isComplete;

          return (
            <li
              key={step.id}
              className={cn(
                'relative flex-1 flex flex-col items-center sm:items-start',
                index !== steps.length - 1 && 'pe-2 sm:pe-4'
              )}
            >
              {/* Connector line */}
              {index !== 0 && (
                <div
                  aria-hidden="true"
                  className={cn(
                    'absolute top-4 -start-[50%] w-full h-0.5 -translate-y-1/2',
                    index <= currentStepIndex ? 'bg-teal-600' : 'bg-[var(--border-default)]'
                  )}
                />
              )}

              <button
                type="button"
                disabled={!isClickable}
                onClick={() => isClickable && onStepClick(index)}
                aria-current={isCurrent ? 'step' : undefined}
                className={cn(
                  'group relative flex items-center gap-2.5 focus-ring rounded-lg p-1 text-start',
                  isClickable ? 'cursor-pointer hover:opacity-80' : 'cursor-default'
                )}
              >
                {/* Step indicator circle */}
                <span
                  className={cn(
                    'flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors select-none z-10',
                    isComplete && 'bg-teal-600 text-white',
                    isCurrent && 'border-2 border-teal-600 bg-[var(--surface-card)] text-teal-700 dark:text-teal-300 shadow-xs',
                    isError && 'bg-rose-600 text-white',
                    isUpcoming && 'border border-[var(--border-strong)] bg-[var(--surface-subtle)] text-[var(--text-muted)]'
                  )}
                >
                  {isComplete ? (
                    <Check className="h-4 w-4" />
                  ) : isError ? (
                    <X className="h-4 w-4" />
                  ) : (
                    index + 1
                  )}
                </span>

                {/* Step labels */}
                <div className="hidden sm:flex flex-col">
                  <span
                    className={cn(
                      'text-xs font-semibold leading-tight',
                      isCurrent && 'text-teal-700 dark:text-teal-300 font-bold',
                      isComplete && 'text-[var(--text-primary)]',
                      isUpcoming && 'text-[var(--text-muted)]',
                      isError && 'text-rose-600 dark:text-rose-400 font-bold'
                    )}
                  >
                    {step.title}
                  </span>
                  {step.description && (
                    <span className="text-[10px] text-[var(--text-muted)]">
                      {step.description}
                    </span>
                  )}
                </div>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
};

