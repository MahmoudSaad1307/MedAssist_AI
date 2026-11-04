import React, { useId } from 'react';
import { cn } from '@/shared/utils/cn';
import { AlertCircle } from 'lucide-react';

export interface InputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  helperText?: string;
  error?: string;
  startIcon?: React.ReactNode;
  endIcon?: React.ReactNode;
}

export const Input = React.forwardRef<HTMLInputElement, InputProps>(
  (
    {
      className,
      label,
      helperText,
      error,
      startIcon,
      endIcon,
      id: customId,
      disabled,
      required,
      type = 'text',
      ...props
    },
    ref
  ) => {
    const generatedId = useId();
    const id = customId || generatedId;
    const errorId = `${id}-error`;
    const helperId = `${id}-helper`;

    const describedBy = [
      error ? errorId : null,
      helperText ? helperId : null,
    ].filter(Boolean).join(' ') || undefined;

    return (
      <div className="w-full space-y-1.5 text-start">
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

        <div className="relative flex items-center">
          {startIcon && (
            <div className="pointer-events-none absolute start-3.5 flex items-center text-[var(--text-muted)]" aria-hidden="true">
              {startIcon}
            </div>
          )}

          <input
            ref={ref}
            id={id}
            type={type}
            disabled={disabled}
            required={required}
            aria-invalid={Boolean(error)}
            aria-describedby={describedBy}
            className={cn(
              'w-full min-h-[44px] rounded-lg border bg-[var(--surface-card)] px-3.5 py-2.5 text-xs sm:text-sm text-[var(--text-primary)] transition placeholder:text-[var(--text-muted)] focus-ring disabled:cursor-not-allowed disabled:opacity-50',
              error
                ? 'border-rose-500 focus-visible:outline-rose-500'
                : 'border-[var(--border-default)] hover:border-[var(--border-strong)]',
              startIcon && 'ps-10',
              endIcon && 'pe-10',
              className
            )}
            {...props}
          />

          {endIcon && !error && (
            <div className="absolute end-3.5 flex items-center text-[var(--text-muted)]" aria-hidden="true">
              {endIcon}
            </div>
          )}

          {error && (
            <div className="pointer-events-none absolute end-3.5 flex items-center text-rose-500" aria-hidden="true">
              <AlertCircle className="h-4 w-4" />
            </div>
          )}
        </div>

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

Input.displayName = 'Input';

