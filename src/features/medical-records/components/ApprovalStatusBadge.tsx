import React from 'react';
import { useTranslation } from 'react-i18next';
import type { ExplanationReviewStatus } from '../models/medical-records';

export const ApprovalStatusBadge: React.FC<{ status: ExplanationReviewStatus }> = ({ status }) => {
  const { t } = useTranslation('medicalRecords');
  return <span className="inline-flex rounded-full border border-[var(--border-default)] px-3 py-1 text-xs font-semibold">
    {t(`explanationStatus.${status}`)}
  </span>;
};
