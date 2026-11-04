import React from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';
import { getErrorMessage } from '@/core/api/error-messages';
import { useTranslation } from 'react-i18next';
import { cn } from '@/shared/utils/cn';

interface ErrorStateProps {
  error: unknown;
  onRetry?: () => void;
  title?: string;
  className?: string;
}

export const ErrorState: React.FC<ErrorStateProps> = ({
  error,
  onRetry,
  title,
  className,
}) => {
  const { t } = useTranslation('common');
  const message = getErrorMessage(error);

  return (
    <div
      role="alert"
      className={cn(
        'rounded-xl border border-rose-500/25 bg-rose-500/5 p-6 text-center space-y-4 shadow-xs',
        className
      )}
    >
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-600 dark:text-rose-400">
        <AlertCircle className="h-6 w-6" />
      </div>

      <div className="space-y-1">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          {title || t('status.errorOccurred', { defaultValue: 'Unable to Load Data' })}
        </h3>
        <p className="text-xs text-[var(--text-secondary)] max-w-md mx-auto leading-relaxed">
          {message}
        </p>
      </div>

      {onRetry && (
        <div className="pt-1">
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{t('actions.retry')}</span>
          </button>
        </div>
      )}
    </div>
  );
};

