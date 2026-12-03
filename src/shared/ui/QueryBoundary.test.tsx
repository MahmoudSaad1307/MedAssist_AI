import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { UseQueryResult } from '@tanstack/react-query';
import i18n from '@/core/i18n/i18n';
import { QueryBoundary } from './QueryBoundary';

/** A finished query whose list came back empty. */
const emptyList = {
  data: { items: [], total: 0 },
  isLoading: false,
  isError: false,
  error: null,
  refetch: () => undefined,
} as unknown as UseQueryResult<{ items: string[]; total: number }>;

describe("QueryBoundary: an empty list is announced in the page's language", () => {
  it('in Arabic on the Arabic page', async () => {
    await i18n.changeLanguage('ar');
    render(<QueryBoundary query={emptyList}>{() => null}</QueryBoundary>);

    expect(screen.getByText('لا توجد سجلات')).toBeInTheDocument();
    expect(screen.getByText('لا توجد بيانات متاحة في هذا القسم حاليًا.')).toBeInTheDocument();
    expect(screen.queryByText('No Records Found')).not.toBeInTheDocument();
  });

  it("in English on the English page, and a page's own text still comes first", async () => {
    await i18n.changeLanguage('en');
    const { rerender } = render(<QueryBoundary query={emptyList}>{() => null}</QueryBoundary>);
    expect(screen.getByText('No Records Found')).toBeInTheDocument();

    rerender(
      <QueryBoundary query={emptyList} emptyTitle="No reminders yet">
        {() => null}
      </QueryBoundary>
    );
    expect(screen.getByText('No reminders yet')).toBeInTheDocument();
  });
});
