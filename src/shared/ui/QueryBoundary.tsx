import React from 'react';
import { useTranslation } from 'react-i18next';
import type { UseQueryResult } from '@tanstack/react-query';
import { CardSkeleton } from './Skeleton';
import { ErrorState } from './ErrorState';
import { EmptyState } from './EmptyState';

export interface QueryBoundaryProps<TData> {
  /** The TanStack Query result object */
  query: UseQueryResult<TData, unknown>;
  /** Render prop executed on success when data is present */
  children: (data: TData) => React.ReactNode;
  /** Custom loading skeleton or element */
  loadingFallback?: React.ReactNode;
  /** Number of skeleton cards if default skeleton is used */
  skeletonCount?: number;
  /** Custom check to evaluate whether returned data is considered empty */
  isEmpty?: (data: TData) => boolean;
  /** Custom element to render when data is empty */
  emptyFallback?: React.ReactNode;
  /** Empty state title */
  emptyTitle?: string;
  /** Empty state description */
  emptyDescription?: string;
  /** Empty state CTA button */
  emptyAction?: { label: string; onClick: () => void };
  /** Optional custom error header */
  errorTitle?: string;
}

/**
 * Universal 4-state query boundary:
 * 1. Loading -> Skeleton Loader (never a blank screen)
 * 2. Error -> ErrorState with friendly translated error message & retry button
 * 3. Empty -> EmptyState with clean iconography & guidance
 * 4. Success -> children(data)
 */
export function QueryBoundary<TData>({
  query,
  children,
  loadingFallback,
  skeletonCount = 3,
  isEmpty,
  emptyFallback,
  emptyTitle: customEmptyTitle,
  emptyDescription: customEmptyDescription,
  emptyAction,
  errorTitle,
}: QueryBoundaryProps<TData>): React.ReactElement {
  const { t } = useTranslation('common');
  // In the page's language, unless the page gives its own text.
  const emptyTitle = customEmptyTitle ?? t('status.noRecords', { defaultValue: 'No Records Found' });
  const emptyDescription =
    customEmptyDescription ??
    t('status.noRecordsDescription', {
      defaultValue: 'There is currently no data available for this section.',
    });
  const { data, isLoading, isError, error, refetch } = query;

  // 1. Loading State
  if (isLoading) {
    if (loadingFallback) {
      return <>{loadingFallback}</>;
    }
    return <CardSkeleton count={skeletonCount} />;
  }

  // 2. Error State
  if (isError) {
    return (
      <ErrorState
        error={error}
        title={errorTitle}
        onRetry={() => void refetch()}
      />
    );
  }

  // 3. Empty State check
  if (data === undefined || data === null) {
    return emptyFallback ? (
      <>{emptyFallback}</>
    ) : (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  const checkEmpty = (): boolean => {
    if (isEmpty) {
      return isEmpty(data);
    }

    // Auto-detect array
    if (Array.isArray(data)) {
      return data.length === 0;
    }

    // Auto-detect standard contract list shapes: { items: [], total: 0 }
    if (typeof data === 'object' && data !== null) {
      const record = data as Record<string, unknown>;
      if (Array.isArray(record.items)) {
        return record.items.length === 0;
      }
      if (Array.isArray(record.results)) {
        return record.results.length === 0;
      }
    }

    return false;
  };

  if (checkEmpty()) {
    return emptyFallback ? (
      <>{emptyFallback}</>
    ) : (
      <EmptyState
        title={emptyTitle}
        description={emptyDescription}
        action={emptyAction}
      />
    );
  }

  // 4. Success State
  return <>{children(data)}</>;
}

