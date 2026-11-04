import React from 'react';
import { cn } from '@/shared/utils/cn';

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'primary' | 'success' | 'warning' | 'danger' | 'info' | 'neutral';
  icon?: React.ReactNode;
  size?: 'sm' | 'md';
}

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = 'neutral',
  icon,
  size = 'md',
  children,
  ...props
}) => {
  const variants = {
    primary:
      'bg-teal-500/15 text-teal-800 dark:text-teal-300 border-teal-500/20',
    success:
      'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/20',
    warning:
      'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/20',
    danger:
      'bg-rose-500/15 text-rose-800 dark:text-rose-300 border-rose-500/20',
    info:
      'bg-blue-500/15 text-blue-800 dark:text-blue-300 border-blue-500/20',
    neutral:
      'bg-[var(--surface-subtle)] text-[var(--text-secondary)] border-[var(--border-default)]',
  };

  const sizes = {
    sm: 'text-[10px] px-2 py-0.5 gap-1',
    md: 'text-xs px-2.5 py-1 gap-1.5',
  };

  return (
    <span
      className={cn(
        'inline-flex items-center font-semibold rounded-md border tracking-wide select-none',
        variants[variant],
        sizes[size],
        className
      )}
      {...props}
    >
      {icon && <span className="shrink-0" aria-hidden="true">{icon}</span>}
      <span>{children}</span>
    </span>
  );
};

