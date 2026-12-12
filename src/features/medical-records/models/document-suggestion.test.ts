import { describe, expect, it } from 'vitest';
import { canOpenLabReview, describeSuggestion } from './document-suggestion';
import type { CategorySuggestion, MedicalDocument } from './medical-records';

type Input = Pick<MedicalDocument, 'category' | 'status' | 'suggestion'>;

function doc(overrides: Partial<Input> = {}): Input {
  return { category: 'laboratory', status: 'needs_review', suggestion: undefined, ...overrides };
}

const rule = (category: CategorySuggestion['category'], confidence = 0.85): CategorySuggestion => ({ category, source: 'rule', confidence });
const ai = (category: CategorySuggestion['category'], confidence = 0.6): CategorySuggestion => ({ category, source: 'ai', confidence });

describe('describeSuggestion', () => {
  it('is pending while the document is still being read', () => {
    expect(describeSuggestion(doc({ status: 'uploaded' }))).toEqual({ kind: 'pending' });
    expect(describeSuggestion(doc({ status: 'processing', suggestion: null }))).toEqual({ kind: 'pending' });
  });

  it('says there is no suggestion once processing is over and nothing was suggested', () => {
    for (const status of ['needs_review', 'validated', 'failed'] as const) {
      expect(describeSuggestion(doc({ status }))).toEqual({ kind: 'none' });
      expect(describeSuggestion(doc({ status, suggestion: null }))).toEqual({ kind: 'none' });
    }
  });

  it('reports agreement when the suggestion matches the chosen category', () => {
    expect(describeSuggestion(doc({ category: 'imaging', suggestion: rule('imaging', 0.91) }))).toEqual({
      kind: 'agrees', category: 'imaging', source: 'rule', confidence: 0.91, needsConfirmation: false,
    });
  });

  it('reports a difference and keeps the chosen category out of the result', () => {
    const view = describeSuggestion(doc({ category: 'laboratory', suggestion: rule('imaging') }));
    expect(view).toMatchObject({ kind: 'differs', category: 'imaging', source: 'rule', needsConfirmation: false });
  });

  it('always asks a person to confirm an AI suggestion, even when it agrees', () => {
    expect(describeSuggestion(doc({ category: 'imaging', suggestion: ai('imaging') }))).toMatchObject({ kind: 'agrees', needsConfirmation: true });
    expect(describeSuggestion(doc({ category: 'laboratory', suggestion: ai('medication') }))).toMatchObject({ kind: 'differs', needsConfirmation: true });
  });
});

describe('canOpenLabReview', () => {
  it('is open for a document filed as laboratory', () => {
    expect(canOpenLabReview(doc({ category: 'laboratory' }))).toBe(true);
    expect(canOpenLabReview(doc({ category: 'laboratory', suggestion: rule('imaging') }))).toBe(true);
  });

  it('is open for another category when the rules were confident it is a lab report', () => {
    expect(canOpenLabReview(doc({ category: 'imaging', suggestion: rule('laboratory') }))).toBe(true);
  });

  it('is closed when only the AI thinks it is a lab report, because no values were extracted for it', () => {
    expect(canOpenLabReview(doc({ category: 'imaging', suggestion: ai('laboratory') }))).toBe(false);
  });

  it('is closed for documents that are not laboratory reports', () => {
    expect(canOpenLabReview(doc({ category: 'imaging' }))).toBe(false);
    expect(canOpenLabReview(doc({ category: 'medication', suggestion: rule('medication') }))).toBe(false);
    expect(canOpenLabReview(doc({ category: 'imaging', suggestion: null }))).toBe(false);
  });
});
