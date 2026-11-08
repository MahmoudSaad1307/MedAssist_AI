import React from 'react';
import {
  getLabRangeStatus,
  getLabRangeStatusLabel,
  type ReferenceRange,
} from '../models/medical-records';

interface ReferenceRangeBarProps {
  value: number;
  unit: string;
  range: ReferenceRange;
}

export const ReferenceRangeBar: React.FC<ReferenceRangeBarProps> = ({ value, unit, range }) => {
  const span = Math.max(range.high - range.low, 1);
  const min = range.low - span * 0.5;
  const max = range.high + span * 0.5;
  const position = Math.min(100, Math.max(0, ((value - min) / (max - min)) * 100));
  const status = getLabRangeStatus(value, range);
  const markerColor = status === 'within-range' ? '#0f766e' : '#b45309';

  return (
    <figure className="space-y-2" aria-label={`${getLabRangeStatusLabel(status)}: ${value} ${unit}`}>
      <div className="relative h-3 overflow-visible rounded-full bg-[var(--surface-subtle)]">
        <div className="absolute inset-y-0 rounded-full bg-emerald-500/25" style={{ left: '25%', width: '50%' }} />
        <span
          className="absolute top-1/2 h-5 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full ring-2 ring-[var(--surface-card)]"
          style={{ left: `${position}%`, backgroundColor: markerColor }}
        />
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--text-secondary)]">
        <span>Low: {range.low} {unit}</span>
        <span>High: {range.high} {unit}</span>
      </div>
      <figcaption className="text-xs font-semibold text-[var(--text-primary)]">
        {getLabRangeStatusLabel(status)}
      </figcaption>
    </figure>
  );
};
