import { CheckCircle2, Info } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { describeSuggestion } from '../models/document-suggestion';
import type { MedicalDocument } from '../models/medical-records';
import { DocumentCategoryBadge } from './DocumentCategoryBadge';

interface CategorySuggestionProps {
  document: Pick<MedicalDocument, 'category' | 'status' | 'suggestion'>;
}

/**
 * Shows what the system suggests next to the category chosen at upload. Meaning is carried by words and an
 * icon, never by colour alone, and the block is plain text so screen readers read it in order.
 */
export function CategorySuggestion({ document }: CategorySuggestionProps) {
  const { t } = useTranslation('medicalRecordsDocs');
  const view = describeSuggestion(document);

  if (view.kind === 'pending' || view.kind === 'none') {
    return <p className="mt-3 text-sm text-[var(--text-secondary)]">{t(`detail.suggestion.${view.kind}`)}</p>;
  }

  const Icon = view.kind === 'agrees' ? CheckCircle2 : Info;
  return (
    <div className="mt-4 space-y-2 rounded-xl border border-[var(--border-default)] p-4" data-testid="category-suggestion">
      <p className="flex items-start gap-2 text-sm font-semibold text-[var(--text-primary)]">
        <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>{t(`detail.suggestion.${view.kind}`)}</span>
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-xs text-[var(--text-secondary)]">{t('detail.suggestion.suggestedLabel')}</span>
        <DocumentCategoryBadge category={view.category} />
      </div>
      <p className="text-xs text-[var(--text-secondary)]">
        {t('detail.suggestion.basis', {
          source: t(`detail.suggestion.source.${view.source}`),
          percent: Math.round(view.confidence * 100),
        })}
      </p>
      {view.needsConfirmation && (
        <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">{t('detail.suggestion.aiNeedsConfirmation')}</p>
      )}
      <p className="text-xs text-[var(--text-secondary)]">{t('detail.suggestion.neverReplaces')}</p>
    </div>
  );
}
