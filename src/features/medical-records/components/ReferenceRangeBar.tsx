import React from 'react';
import { useTranslation } from 'react-i18next';
import { getRangeStatus, isValidReferenceRange } from '../models/lab-logic';
import type { LabReferenceRange } from '../models/medical-records';

interface ReferenceRangeBarProps { value: number; unit: string; range: LabReferenceRange; }
export const ReferenceRangeBar: React.FC<ReferenceRangeBarProps> = ({ value, unit, range }) => {
  const { i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const hasLow = range.low !== null && Number.isFinite(range.low);
  const hasHigh = range.high !== null && Number.isFinite(range.high);
  const validRange = isValidReferenceRange(range);
  const status = validRange ? getRangeStatus(value, range) : 'unknown';
  const statusLabel = shared(`rangeStatus.${status}`);
  const low = hasLow ? range.low as number : value - Math.max(Math.abs(value) * 0.25, 1);
  const high = hasHigh ? range.high as number : value + Math.max(Math.abs(value) * 0.25, 1);
  const span = Math.max(high - low, Math.max(Math.abs(value) * 0.1, 1));
  const min = low - span * 0.35;
  const max = high + span * 0.35;
  const position = Math.min(100, Math.max(0, ((value - min) / Math.max(max - min, 1)) * 100));
  const start = hasLow ? ((low - min) / (max - min)) * 100 : 0;
  const end = hasHigh ? ((high - min) / (max - min)) * 100 : 100;
  const number = (n: number | null) => n === null ? shared('rangeStatus.unknown') : new Intl.NumberFormat(i18n.language).format(n);
  return <figure className="space-y-2">
    <div className="relative h-3 rounded-full bg-[var(--surface-subtle)]" aria-hidden="true">
      {validRange && (hasLow || hasHigh) && <span className="absolute inset-y-0 rounded-full border-y" style={{ insetInlineStart: `${Math.max(0, start)}%`, width: `${Math.max(0, Math.min(100, end) - Math.max(0, start))}%`, borderColor: 'var(--chart-series-1)', backgroundColor: 'color-mix(in srgb, var(--chart-series-1) 20%, transparent)' }} />}
      <span className="absolute top-1/2 h-5 w-1 -translate-y-1/2 rounded-full ring-2 ring-[var(--surface-card)]" style={{ insetInlineStart: `${position}%`, backgroundColor: 'var(--chart-marker)' }} />
    </div>
    <div className="flex flex-wrap justify-between gap-2 text-xs text-[var(--text-secondary)]">
      <span>{shared('labels.low')}: {number(range.low)} {unit}</span>
      <span>{shared('labels.high')}: {number(range.high)} {unit}</span>
    </div>
    <figcaption className="text-xs font-semibold text-[var(--text-primary)]">{statusLabel}</figcaption>
  </figure>;
};
