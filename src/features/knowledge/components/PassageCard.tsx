import React from 'react';
import type { PassageItem, RelevanceLabel } from '../models/knowledge';
import { SourceBlock } from './SourceBlock';
import { CheckCircle2, AlertCircle, Quote } from 'lucide-react';

interface PassageCardProps {
  passage: PassageItem;
}

export const PassageCard: React.FC<PassageCardProps> = ({ passage }) => {
  const renderRelevanceBadge = (label: RelevanceLabel, score: number) => {
    const percent = Math.round(score * 100);

    switch (label) {
      case 'high':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>High Relevance ({percent}%)</span>
          </span>
        );
      case 'medium':
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300 border border-amber-500/20">
            <CheckCircle2 className="h-3.5 w-3.5" />
            <span>Medium Relevance ({percent}%)</span>
          </span>
        );
      case 'low':
      default:
        return (
          <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-500/20">
            <AlertCircle className="h-3.5 w-3.5" />
            <span>Low Relevance ({percent}%)</span>
          </span>
        );
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-4 text-start shadow-xs hover:border-teal-500/40 transition">
      {/* Header: Relevance Label & ID */}
      <div className="flex items-center justify-between">
        {renderRelevanceBadge(passage.relevance_label, passage.score)}
        <span className="font-mono text-[11px] text-[var(--text-muted)]">
          {passage.chunk_id}
        </span>
      </div>

      {/* The EXACT passage text (strictly verbatim as stored in DB) */}
      <div className="relative ps-4 border-s-2 border-teal-500/50 py-1">
        <Quote className="h-4 w-4 text-teal-600/30 absolute -start-2 -top-1" />
        <p className="text-xs sm:text-sm text-[var(--text-primary)] leading-relaxed font-sans">
          {passage.text}
        </p>
      </div>

      {/* Source Block */}
      <SourceBlock source={passage.source} />
    </div>
  );
};

