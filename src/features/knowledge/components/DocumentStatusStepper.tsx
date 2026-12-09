import React from 'react';
import type { DocumentPipelineStatus } from '../models/knowledge';
import { Check, X, RotateCw, Clock } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface DocumentStatusStepperProps {
  status: DocumentPipelineStatus;
  errorMessage?: string | null;
}

const STAGES: { key: DocumentPipelineStatus; label: string }[] = [
  { key: 'uploaded', label: 'Uploaded' },
  { key: 'extracting', label: 'Extracting' },
  { key: 'chunking', label: 'Chunking' },
  { key: 'embedding', label: 'Embedding' },
  { key: 'stored', label: 'Stored' },
];

export const DocumentStatusStepper: React.FC<DocumentStatusStepperProps> = ({
  status,
  errorMessage,
}) => {
  const currentIndex = STAGES.findIndex((s) => s.key === status);
  const isFailed = status === 'failed';
  const isStored = status === 'stored';

  return (
    <div className="space-y-2 text-start">
      <div className="flex items-center gap-1.5 sm:gap-2">
        {STAGES.map((stage, idx) => {
          const isPassed =
            !isFailed && (currentIndex === -1 || idx < currentIndex || (isStored && idx === currentIndex));
          const isCurrent = !isFailed && !isStored && stage.key === status;
          const isPending = !isFailed && idx > currentIndex;

          return (
            <div key={stage.key} className="flex items-center gap-1 sm:gap-2 flex-1 min-w-0">
              <div
                className={cn(
                  'flex items-center gap-1 rounded-md px-2 py-1 text-[10px] font-semibold transition shrink-0',
                  isPassed && 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20',
                  isCurrent && 'bg-teal-600 text-white shadow-2xs font-bold animate-pulse',
                  isPending && 'bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border-subtle)]',
                  isFailed && idx === 0 && 'bg-slate-200 text-slate-700'
                )}
              >
                {isPassed && <Check className="h-3 w-3 shrink-0" />}
                {isCurrent && <RotateCw className="h-3 w-3 animate-spin shrink-0" />}
                {isPending && <Clock className="h-3 w-3 shrink-0" />}
                <span className="truncate">{stage.label}</span>
              </div>

              {idx < STAGES.length - 1 && (
                <div
                  className={cn(
                    'h-0.5 flex-1 min-w-2',
                    isPassed ? 'bg-emerald-500' : 'bg-[var(--border-subtle)]'
                  )}
                />
              )}
            </div>
          );
        })}

        {isFailed && (
          <div className="inline-flex items-center gap-1 rounded-md bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-400 border border-rose-500/30">
            <X className="h-3 w-3" />
            <span>Failed</span>
          </div>
        )}
      </div>

      {isFailed && errorMessage && (
        <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
          Failure detail: {errorMessage}
        </p>
      )}
    </div>
  );
};

