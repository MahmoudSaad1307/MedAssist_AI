import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { DocumentStatusStepper } from './DocumentStatusStepper';

describe('DocumentStatusStepper', () => {
  it('marks Stored as completed without spinning when status is stored', () => {
    const { container } = render(<DocumentStatusStepper status="stored" />);

    expect(container.querySelector('.animate-spin')).toBeNull();
    expect(container.querySelector('.animate-pulse')).toBeNull();

    const storedBadge = screen.getByText('Stored').closest('div');
    expect(storedBadge?.className).toContain('bg-emerald-500/10');
  });

  it('shows spinner only on the active in-progress stage', () => {
    const { container } = render(<DocumentStatusStepper status="embedding" />);

    expect(container.querySelectorAll('.animate-spin')).toHaveLength(1);
    const embeddingBadge = screen.getByText('Embedding').closest('div');
    expect(embeddingBadge?.className).toContain('animate-pulse');
    expect(embeddingBadge?.querySelector('.animate-spin')).not.toBeNull();

    const storedBadge = screen.getByText('Stored').closest('div');
    expect(storedBadge?.querySelector('.animate-spin')).toBeNull();
  });

  it('shows Failed badge and error detail when status is failed', () => {
    render(<DocumentStatusStepper status="failed" errorMessage="PDF unreadable" />);

    expect(screen.getByText('Failed')).toBeInTheDocument();
    expect(screen.getByText('Failure detail: PDF unreadable')).toBeInTheDocument();
  });
});
