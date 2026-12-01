import { describe, it, expect } from 'vitest';
import { narrowingHint } from './narrowing-hint';

describe('narrowingHint: the step 2 tip while the search is wide open', () => {
  it('mentions both when no time of day and no doctor are chosen', () => {
    expect(narrowingHint('any', null, false, false)).toBe(
      'Showing all times and all doctors. To narrow the times above, pick a time of day or a doctor below.'
    );
  });

  it('mentions only what is still open', () => {
    expect(narrowingHint('any', 'doc_004', false, false)).toMatch(/^Showing all times of day\./);
    expect(narrowingHint('morning', null, false, false)).toMatch(/^Showing all doctors\./);
  });

  it('says nothing once the time and the doctor are set, or a specialty limits the doctors', () => {
    expect(narrowingHint('morning', 'doc_004', false, false)).toBeNull();
    expect(narrowingHint('morning', null, true, false)).toBeNull();
  });

  it('speaks Arabic on the Arabic page', () => {
    expect(narrowingHint('any', null, false, true)).toMatch(/^نعرض كل الأوقات وكل الأطباء\./);
  });
});
