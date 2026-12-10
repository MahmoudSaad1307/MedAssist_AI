import React from 'react';
import { useTranslation } from 'react-i18next';
import { canChartAsOneSeries, getRangeStatus } from '../models/lab-logic';
import type { ValidatedObservation } from '../models/medical-records';
import { TrendDataTable } from './TrendDataTable';

interface LabTrendChartProps { observations: ValidatedObservation[]; seriesName: string; }
export const LabTrendChart: React.FC<LabTrendChartProps> = ({ observations, seriesName }) => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  if (observations.length === 0) return <p className="text-sm text-[var(--text-secondary)]">{t('chart.empty')}</p>;
  if (!canChartAsOneSeries(observations)) return <p role="status" className="text-sm text-[var(--text-secondary)]">{shared('messages.mixedUnitsNotCharted')}</p>;
  const ordered = [...observations].sort((a, b) => a.observed_on.localeCompare(b.observed_on));
  const values = ordered.map((item) => item.value_number);
  const lows = ordered.map((item) => item.low).filter((value): value is number => value !== null);
  const highs = ordered.map((item) => item.high).filter((value): value is number => value !== null);
  const minValue = Math.min(...values, ...lows);
  const maxValue = Math.max(...values, ...highs);
  const padding = Math.max((maxValue - minValue) * 0.15, 1);
  const minY = minValue - padding;
  const maxY = maxValue + padding;
  const width = 620;
  const height = 220;
  const left = 44;
  const right = 18;
  const top = 18;
  const bottom = 40;
  const plotWidth = width - left - right;
  const plotHeight = height - top - bottom;
  const timestamps = ordered.map((item) => Date.parse(`${item.observed_on}T00:00:00Z`));
  if (timestamps.some((timestamp) => !Number.isFinite(timestamp))) return <p role="status" className="text-sm text-[var(--text-secondary)]">{t('chart.invalidDates')}</p>;
  const minDate = Math.min(...timestamps);
  const maxDate = Math.max(...timestamps);
  const toX = (date: string) => {
    const timestamp = Date.parse(`${date}T00:00:00Z`);
    return left + (maxDate === minDate ? plotWidth / 2 : ((timestamp - minDate) / (maxDate - minDate)) * plotWidth);
  };
  const toY = (value: number) => top + ((maxY - value) / Math.max(maxY - minY, 1)) * plotHeight;
  const path = ordered.map((item) => `${toX(item.observed_on)},${toY(item.value_number)}`).join(' ');
  const unit = ordered[0]?.unit ?? '';
  const formatDate = (date: string, options: Intl.DateTimeFormatOptions = { dateStyle: 'medium' }) => new Intl.DateTimeFormat(i18n.language, options).format(new Date(`${date}T12:00:00`));
  const textAlternative = ordered.map((item) => `${formatDate(item.observed_on)}: ${new Intl.NumberFormat(i18n.language).format(item.value_number)} ${item.unit}, ${shared(`rangeStatus.${getRangeStatus(item.value_number, { low: item.low, high: item.high, text: null })}`)}`).join('; ');
  return <div className="space-y-3">
    <p className="text-sm text-[var(--text-secondary)]">{t('chart.textAlternative', { seriesName, details: textAlternative })}</p>
    {ordered.length === 1 ? <p className="text-sm text-[var(--text-secondary)]">{t('chart.singlePoint')}</p> : null}
    {/* A scrollable chart must be reachable by keyboard (axe: scrollable-region-focusable). */}
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
    <div className="overflow-x-auto focus-visible:outline focus-visible:outline-2 focus-visible:outline-teal-600" tabIndex={0} role="group" aria-label={t('chart.seriesLegend', { seriesName })}>
      {/* Keep the numeric time axis LTR in Arabic; surrounding labels and the data table follow document RTL. */}
      <svg style={{ direction: "ltr" }} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={t('chart.visualLabel', { seriesName })} className="w-full min-w-[420px]">
        <line x1={left} y1={top} x2={left} y2={height - bottom} stroke="currentColor" opacity=".25" />
        <line x1={left} y1={height - bottom} x2={width - right} y2={height - bottom} stroke="currentColor" opacity=".25" />
        <polyline points={path} fill="none" stroke="var(--chart-series-1)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        {ordered.map((item) => {
          const status = getRangeStatus(item.value_number, { low: item.low, high: item.high, text: null });
          const out = status === 'above_range' || status === 'below_range';
          return <g key={item.observation_id}>
            {item.low !== null && item.high !== null && <line x1={toX(item.observed_on)} x2={toX(item.observed_on)} y1={toY(item.high)} y2={toY(item.low)} stroke="var(--chart-range)" strokeWidth="5" strokeDasharray="2 2" />}
            {out ? <path d={`M ${toX(item.observed_on)} ${toY(item.value_number) - 7} l 7 12 h -14 z`} fill="var(--chart-alert)" stroke="currentColor" strokeWidth=".8" /> : <circle cx={toX(item.observed_on)} cy={toY(item.value_number)} r="5" fill="var(--chart-series-1)" stroke="var(--surface-card)" strokeWidth="2" />}
            <text x={toX(item.observed_on)} y={height - 14} textAnchor="middle" fontSize="10" fill="currentColor">{formatDate(item.observed_on, { month: 'short', day: 'numeric' })}</text>
            {out && <text x={toX(item.observed_on)} y={toY(item.value_number) - 13} textAnchor="middle" fontSize="10" fill="var(--chart-alert)">! {shared(`rangeStatus.${status}`)}</text>}
          </g>;
        })}
      </svg>
    </div>
    <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
      <span>{t('chart.seriesLegend', { seriesName })} · {unit}</span>
      <span>{t('chart.outOfRangeLegend')}</span>
    </div>
    <TrendDataTable observations={ordered} seriesName={seriesName} />
  </div>;
};
