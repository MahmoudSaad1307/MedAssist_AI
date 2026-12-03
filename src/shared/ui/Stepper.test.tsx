import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Stepper, type StepItem } from './Stepper';

const STEPS: StepItem[] = [
  { id: 'when', title: 'Tell us when', description: 'Your request' },
  { id: 'confirm', title: 'Confirm', description: 'Review Dates' },
  { id: 'slots', title: 'Pick a slot', description: 'Choose Time' },
  { id: 'finalize', title: 'Complete', description: 'Summary' },
];

describe('Stepper', () => {
  it("draws each line after a step's label, up to the next step, coloured once that next step is reached", () => {
    render(<Stepper steps={STEPS} currentStepIndex={2} />);

    const items = screen.getAllByRole('listitem');
    // A line between two steps sits after the first one's circle and label, never across them.
    const lines = items.map((item) => item.querySelector(':scope > div[aria-hidden="true"]'));
    expect(lines.slice(0, 3).every((line) => line?.previousElementSibling?.tagName === 'BUTTON')).toBe(true);
    expect(lines[3]).toBeNull(); // nothing after the last step

    // Steps 1 → 2 and 2 → 3 are done; 3 → 4 is still ahead.
    expect(lines.map((line) => line?.className.includes('bg-teal-600'))).toEqual([true, true, false, undefined]);
    expect(screen.getByRole('button', { current: 'step' })).toHaveTextContent('Pick a slot');
  });
});
