import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StatusBadge } from './StatusBadge';

describe('StatusBadge Accessibility & Provenance', () => {
  it('renders status badge with both icon and text (never color alone)', () => {
    const { container } = render(<StatusBadge status="booked" />);

    // Text check
    expect(screen.getByText(/booked/i)).toBeInTheDocument();

    // Icon check (svg present inside badge)
    const svgIcon = container.querySelector('svg');
    expect(svgIcon).toBeInTheDocument();
  });

  it('correctly labels different statuses with explicit accessible text', () => {
    const { rerender } = render(<StatusBadge status="approved" />);
    expect(screen.getByText(/approved/i)).toBeInTheDocument();

    rerender(<StatusBadge status="taken" />);
    expect(screen.getByText(/taken/i)).toBeInTheDocument();

    rerender(<StatusBadge status="cancelled" />);
    expect(screen.getByText(/cancelled/i)).toBeInTheDocument();

    rerender(<StatusBadge status="pending" />);
    expect(screen.getByText(/pending/i)).toBeInTheDocument();
  });
});

