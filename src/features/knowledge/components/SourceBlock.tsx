import React from 'react';
import type { DocumentSource } from '../models/knowledge';
import { BookOpen, Building2, Calendar, FileText } from 'lucide-react';

interface SourceBlockProps {
  source: DocumentSource;
}

export const SourceBlock: React.FC<SourceBlockProps> = ({ source }) => {
  return (
    <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--surface-subtle)] p-3 space-y-1.5 text-start text-xs">
      <div className="flex items-center gap-1.5 text-[11px] font-bold text-[var(--text-muted)] uppercase tracking-wider">
        <BookOpen className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
        <span>Verified Literature Source</span>
      </div>

      <p className="font-bold text-[var(--text-primary)] text-xs">
        {source.title}
      </p>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-[var(--text-secondary)]">
        <span className="flex items-center gap-1">
          <Building2 className="h-3 w-3 text-teal-600" />
          <span>{source.organization}</span>
        </span>

        <span className="flex items-center gap-1">
          <Calendar className="h-3 w-3 text-teal-600" />
          <span>{source.year}</span>
        </span>

        {source.page && (
          <span className="flex items-center gap-1 font-mono">
            <FileText className="h-3 w-3 text-teal-600" />
            <span>Page {source.page}</span>
          </span>
        )}

        <span className="rounded-md bg-[var(--surface-card)] px-1.5 py-0.5 text-[10px] font-semibold uppercase text-[var(--text-muted)]">
          {source.topic}
        </span>
      </div>
    </div>
  );
};

