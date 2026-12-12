import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import i18n from '@/core/i18n/i18n';
import { CategorySuggestion } from './CategorySuggestion';
import type { MedicalDocument } from '../models/medical-records';

type Input = Pick<MedicalDocument, 'category' | 'status' | 'suggestion'>;

function renderSuggestion(input: Input) {
  return render(<CategorySuggestion document={input} />);
}

beforeEach(async () => {
  await i18n.changeLanguage('en');
  document.documentElement.dir = 'ltr';
});

afterEach(async () => {
  cleanup();
  await i18n.changeLanguage('en');
  document.documentElement.dir = 'ltr';
});

describe('CategorySuggestion', () => {
  it('says the system will suggest a category while the document is being read', () => {
    renderSuggestion({ category: 'laboratory', status: 'processing', suggestion: undefined });
    expect(screen.getByText('The system will suggest a category once the document has been read.')).toBeVisible();
    expect(screen.queryByTestId('category-suggestion')).not.toBeInTheDocument();
  });

  it('says when no category could be decided', () => {
    renderSuggestion({ category: 'laboratory', status: 'needs_review', suggestion: null });
    expect(screen.getByText('The system could not decide on a category for this document.')).toBeVisible();
  });

  it('shows agreement with the chosen category', () => {
    renderSuggestion({ category: 'imaging', status: 'needs_review', suggestion: { category: 'imaging', source: 'rule', confidence: 0.9 } });
    expect(screen.getByText('The system agrees with the category chosen at upload.')).toBeVisible();
    expect(screen.getByText('Based on keyword rules · confidence 90%')).toBeVisible();
    expect(screen.queryByText('This is an AI suggestion. A person must confirm it.')).not.toBeInTheDocument();
  });

  it('shows a different suggestion with its category, basis and the reminder that it never replaces the choice', () => {
    renderSuggestion({ category: 'laboratory', status: 'needs_review', suggestion: { category: 'imaging', source: 'rule', confidence: 0.85 } });
    expect(screen.getByText('The system suggests a different category than the one chosen at upload.')).toBeVisible();
    expect(screen.getByText('Suggested category')).toBeVisible();
    expect(screen.getByText('Imaging')).toBeVisible();
    expect(screen.getByText('Based on keyword rules · confidence 85%')).toBeVisible();
    expect(screen.getByText('A suggestion never replaces the chosen category.')).toBeVisible();
  });

  it('marks an AI suggestion as needing a person to confirm it', () => {
    renderSuggestion({ category: 'laboratory', status: 'needs_review', suggestion: { category: 'medication', source: 'ai', confidence: 0.6 } });
    expect(screen.getByText('Based on an AI check · confidence 60%')).toBeVisible();
    expect(screen.getByText('This is an AI suggestion. A person must confirm it.')).toBeVisible();
  });

  it('adds no live region, so it does not compete with the page status messages', () => {
    renderSuggestion({ category: 'laboratory', status: 'needs_review', suggestion: { category: 'imaging', source: 'ai', confidence: 0.6 } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders in Arabic without English text', async () => {
    await i18n.changeLanguage('ar');
    document.documentElement.dir = 'rtl';
    renderSuggestion({ category: 'laboratory', status: 'needs_review', suggestion: { category: 'imaging', source: 'ai', confidence: 0.6 } });
    expect(screen.getByText('يقترح النظام فئة مختلفة عن الفئة المختارة عند الرفع.')).toBeVisible();
    expect(screen.getByText('بناءً على فحص بالذكاء الاصطناعي · نسبة الثقة 60%')).toBeVisible();
    expect(screen.getByText('هذا اقتراح من الذكاء الاصطناعي. يجب أن يؤكده شخص.')).toBeVisible();
    expect(screen.queryByText(/suggests a different category/)).not.toBeInTheDocument();
    expect(screen.queryByText('Suggested category')).not.toBeInTheDocument();
  });
});
