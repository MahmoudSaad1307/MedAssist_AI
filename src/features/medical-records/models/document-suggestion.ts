import type { CategorySuggestion, MedicalDocument, MedicalDocumentCategory } from './medical-records';

/**
 * What to tell the person about the classifier's suggestion for a document.
 * The suggestion never replaces the category chosen at upload; it is shown beside it.
 */
export type SuggestionView =
  | { kind: 'pending' }
  | { kind: 'none' }
  | {
      kind: 'agrees' | 'differs';
      category: MedicalDocumentCategory;
      source: CategorySuggestion['source'];
      confidence: number;
      /** An AI suggestion always needs a person to confirm it. */
      needsConfirmation: boolean;
    };

type SuggestionInput = Pick<MedicalDocument, 'category' | 'status' | 'suggestion'>;

export function describeSuggestion(document: SuggestionInput): SuggestionView {
  const { suggestion } = document;
  if (!suggestion) {
    // Nothing yet while the document is still being read; afterwards "no suggestion" is a real outcome.
    return document.status === 'uploaded' || document.status === 'processing'
      ? { kind: 'pending' }
      : { kind: 'none' };
  }
  return {
    kind: suggestion.category === document.category ? 'agrees' : 'differs',
    category: suggestion.category,
    source: suggestion.source,
    confidence: suggestion.confidence,
    needsConfirmation: suggestion.source === 'ai',
  };
}

/**
 * Lab values can now be read from a document filed under another category, but only when the rules were
 * confident it is a lab report. An AI-only suggestion does not trigger extraction, so it must not offer
 * a review link that would open an empty page.
 */
export function canOpenLabReview(document: SuggestionInput): boolean {
  if (document.category === 'laboratory') return true;
  return document.suggestion?.category === 'laboratory' && document.suggestion.source === 'rule';
}
