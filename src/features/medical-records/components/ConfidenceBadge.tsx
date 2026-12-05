import React from 'react';
import { useTranslation } from 'react-i18next';
import { LOW_CONFIDENCE_THRESHOLD } from '../models/lab-logic';

interface ConfidenceBadgeProps { confidence: number | null; uncertain: boolean; }
export const ConfidenceBadge: React.FC<ConfidenceBadgeProps> = ({ confidence, uncertain }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const low = uncertain || confidence === null || confidence < LOW_CONFIDENCE_THRESHOLD;
  return <span className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${low ? 'border-amber-500/40 text-amber-800 dark:text-amber-200' : 'border-teal-500/40 text-teal-800 dark:text-teal-200'}`}>
    {confidence === null ? t('confidence.unknown') : t(low ? 'confidence.low' : 'confidence.high', { percent: Math.round(confidence * 100) })}
  </span>;
};
