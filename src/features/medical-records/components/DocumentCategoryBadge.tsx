import React from 'react';
import {
  DOCUMENT_CATEGORY_LABELS,
  type MedicalDocumentCategory,
} from '../models/medical-records';

const CATEGORY_STYLES: Record<MedicalDocumentCategory, string> = {
  laboratory: 'bg-sky-500/10 text-sky-700 dark:text-sky-300',
  imaging: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  medication: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  'clinical-history': 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
};

interface DocumentCategoryBadgeProps {
  category: MedicalDocumentCategory;
}

export const DocumentCategoryBadge: React.FC<DocumentCategoryBadgeProps> = ({ category }) => (
  <span className={`inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ${CATEGORY_STYLES[category]}`}>
    {DOCUMENT_CATEGORY_LABELS[category]}
  </span>
);
