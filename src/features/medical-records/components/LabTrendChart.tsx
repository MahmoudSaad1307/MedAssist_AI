import React from 'react';
import type { LabTrend } from '../models/medical-records';

interface LabTrendChartProps {
  trend: LabTrend;
}

export const LabTrendChart: React.FC<LabTrendChartProps> = ({ trend }) => {
  const values = trend.points.map((point) => point.value);
  const minimum = Math.min(...values, trend.referenceRange.low);
  const maximum = Math.max(...values, trend.referenceRange.high);
  const padding = Math.max((maximum - minimum) * 0.15, 1);
  const minY = minimum - padding;
  const maxY = maximum + padding;
  const chartWidth = 560;
  const chartHeight = 190;
  const left = 48;
  const right = 18;
  const top = 18;
  const bottom = 35;
  const plotWidth = chartWidth - left - right;
  const plotHeight = chartHeight - top - bottom;
  const toX = (index: number) => left + (index / Math.max(trend.points.length - 1, 1)) * plotWidth;
  const toY = (value: number) => top + ((maxY - value) / (maxY - minY)) * plotHeight;
  const linePoints = trend.points
    .map((point, index) => `${toX(index)},${toY(point.value)}`)
    .join(' ');
  const rangeTop = toY(trend.referenceRange.high);
  const rangeBottom = toY(trend.referenceRange.low);

  return (
    <div className="space-y-3">
      <div className="overflow-x-auto">
        <svg
          viewBox={`0 0 ${chartWidth} ${chartHeight}`}
          role="img"
          aria-label={`${trend.testName} trend over ${trend.points.length} visits. Values: ${trend.points.map((point) => `${point.date}: ${point.value} ${trend.unit}`).join('; ')}`}
          className="min-w-[420px] w-full"
        >
          <rect
            x={left}
            y={rangeTop}
            width={plotWidth}
            height={Math.max(0, rangeBottom - rangeTop)}
            fill="#0f766e"
            opacity="0.10"
            rx="5"
          />
          <line x1={left} y1={top} x2={left} y2={chartHeight - bottom} stroke="currentColor" opacity="0.2" />
          <line x1={left} y1={chartHeight - bottom} x2={chartWidth - right} y2={chartHeight - bottom} stroke="currentColor" opacity="0.2" />
          <polyline points={linePoints} fill="none" stroke="#0f766e" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          {trend.points.map((point, index) => (
            <g key={`${point.date}-${point.value}`}>
              <circle cx={toX(index)} cy={toY(point.value)} r="5" fill="#0f766e" stroke="white" strokeWidth="2" />
              <text x={toX(index)} y={chartHeight - 12} textAnchor="middle" fontSize="10" fill="currentColor">
                {point.date.slice(5)}
              </text>
              <text x={toX(index)} y={toY(point.value) - 11} textAnchor="middle" fontSize="11" fontWeight="600" fill="currentColor">
                {point.value}
              </text>
            </g>
          ))}
        </svg>
      </div>
      <div className="flex flex-wrap gap-4 text-xs text-[var(--text-secondary)]">
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-2.5 rounded-full bg-teal-700" /> Recorded value</span>
        <span className="inline-flex items-center gap-2"><span className="h-2.5 w-4 rounded-sm bg-teal-700/20" /> Reference range: {trend.referenceRange.low}–{trend.referenceRange.high} {trend.unit}</span>
      </div>
      <table className="w-full text-start text-xs">
        <caption className="sr-only">Text alternative for {trend.testName} trend chart</caption>
        <thead>
          <tr className="border-b border-[var(--border-default)] text-[var(--text-secondary)]">
            <th scope="col" className="py-2 text-start font-semibold">Visit date</th>
            <th scope="col" className="py-2 text-end font-semibold">Value ({trend.unit})</th>
          </tr>
        </thead>
        <tbody>
          {trend.points.map((point) => (
            <tr key={point.date} className="border-b border-[var(--border-default)] last:border-0">
              <td className="py-2">{point.date}</td>
              <td className="py-2 text-end font-medium tabular-nums">{point.value}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="text-xs text-[var(--text-muted)]">{trend.sourceLabel}</p>
    </div>
  );
};
