import React, { useId } from 'react';
import { cn } from '@/shared/utils/cn';

export interface TextareaProps extends React.TextareaHTMLAttributes<HTMLTextAreaElement> {
  label?: string;
  helperText?: string;
  error?: string;
  maxChars?: number;
  currentCount?: number;
}

export const Textarea = React.forwardRef<HTMLTextAreaElement, TextareaProps>(
  (
    {
      className,
      label,
      helperText,
      error,
      maxChars,
      currentCount,
      id: customId,
      disabled,
      required,
      rows = 3,
      value,
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const id = customId || generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;

    // Calculate count from value if not explicitly passed
    const charCount =
      currentCount !== undefined
        ? currentCount
        : typeof value === 'string'
        ? value.length
        : 0;

    const describedBy = [
      error ? errorId : null,
      helperText ? helperId : null,
    ].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full space-y-1.5 text-start">
        <div className="flex items-center justify-between">
          {label && (
            <label
              htmlFor={id}
              className="block text-xs sm:text-sm font-semibold text-[var(--text-primary)]"
            >
              {label}
              {required && (
                <span className="ms-1 text-rose-500" aria-hidden="true">
                  *
                </span>
              )}
            </label>
          )}

          {maxChars && (
            <span
              className={cn(
                'text-[11px] font-mono',
                charCount > maxChars
                  ? 'text-rose-600 font-bold'
                  : 'text-[var(--text-muted)]'
              )}
              aria-live="polite"
            >
              {charCount} / {maxChars}
            </span>
          )}
        </div>

        <textarea
          ref={ref}
          id={id}
          rows={rows}
          value={value}
          disabled={disabled}
          required={required}
          aria-invalid={Boolean(error)}
          aria-describedby={describedBy}
          className={cn(
            'w-full rounded-lg border bg-[var(--surface-card)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--text-primary)] transition placeholder:text-[var(--text-muted)] focus-ring disabled:cursor-not-allowed disabled:opacity-50 resize-y',
            error
              ? 'border-rose-500 focus-visible:outline-rose-500'
              : 'border-[var(--border-default)] hover:border-[var(--border-strong)]',
            className
          )}
          {...props}
        />

        {error && (
          <p id={errorId} role="alert" className="text-xs text-rose-600 dark:text-rose-400 font-medium">
            {error}
          </p>
        )}

        {!error && helperText && (
          <p id={helperId} className="text-xs text-[var(--text-secondary)]">
            {helperText}
          </p>
        )}
      </div>
    );
  }
);

Textarea.displayName = 'Textarea';

