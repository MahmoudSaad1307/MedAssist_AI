import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface PaginationProps {
  currentPage: number;
  totalPages: number;
  totalItems?: number;
  pageSize?: number;
  onPageChange: (page: number) => void;
  className?: string;
}

export const Pagination: React.FC<PaginationProps> = ({
  currentPage,
  totalPages,
  totalItems,
  onPageChange,
  className,
}) => {
  if (totalPages <= 1) return null;

  return (
    <nav
      aria-label="Pagination Navigation"
      className={cn(
        'flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-[var(--border-default)] text-xs text-[var(--text-secondary)]',
        className
      )}
    >
      <div>
        {totalItems !== undefined && (
          <span>
            Total results: <strong className="font-semibold text-[var(--text-primary)]">{totalItems}</strong>
          </span>
        )}
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(currentPage - 1)}
          className="touch-target flex h-9 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Go to previous page"
        >
          <ChevronLeft className="h-4 w-4 rtl:rotate-180" />
          <span>Previous</span>
        </button>

        <span className="px-3 text-xs font-semibold text-[var(--text-primary)]" aria-current="page">
          Page {currentPage} of {totalPages}
        </span>

        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(currentPage + 1)}
          className="touch-target flex h-9 items-center gap-1 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs font-medium text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring disabled:opacity-40 disabled:cursor-not-allowed"
          aria-label="Go to next page"
        >
          <span>Next</span>
          <ChevronRight className="h-4 w-4 rtl:rotate-180" />
        </button>
      </div>
    </nav>
  );
};

