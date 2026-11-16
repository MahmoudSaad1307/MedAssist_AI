import React from 'react';
import { useDevStore } from '@/dev/dev-store';
import {
  getLabRangeStatus,
  getLabRangeStatusLabel,
  type LabRangeStatus,
  type ReferenceRange,
} from '../models/medical-records';

interface ReferenceRangeBarProps {
  value: number;
  unit: string;
  range: ReferenceRange;
}

const STATUS_AR: Record<LabRangeStatus, string> = {
  'below-range': 'أقل من النطاق المرجعي',
  'within-range': 'ضمن النطاق المرجعي',
  'above-range': 'أعلى من النطاق المرجعي',
};

export const ReferenceRangeBar: React.FC<ReferenceRangeBarProps> = ({ value, unit, range }) => {
  const { language } = useDevStore();
  const isAr = language === 'ar';

  const span = Math.max(range.high - range.low, 1);
  const min = range.low - span * 0.5;
  const max = range.high + span * 0.5;
  const position = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  const status = getLabRangeStatus(value, range);
  const markerColor = status === 'within-range' ? '#0f766e' : '#b45309';
  const label = isAr ? STATUS_AR[status] : getLabRangeStatusLabel(status);

  return (
    <figure className="space-y-2" aria-label={`${label}: ${value} ${unit}`}>
      <div className="relative h-3 overflow-visible rounded-full bg-[var(--surface-subtle)]">
        <div className="absolute inset-y-0 rounded-full bg-emerald-500/25" style={{ left: '25%', width: '50%' }} />
        <span
          className="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--surface-card)]"
          style={{ left: `${position}%`, backgroundColor: markerColor }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>{isAr ? 'الحد الأدنى:' : 'Low:'} <bdi dir="ltr">{range.low} {unit}</bdi></span>
        <span>{isAr ? 'الحد الأعلى:' : 'High:'} <bdi dir="ltr">{range.high} {unit}</bdi></span>
      </div>
      <figcaption className="text-xs font-semibold text-[var(--text-primary)]">
        {label}
      </figcaption>
    </figure>
  );
};
