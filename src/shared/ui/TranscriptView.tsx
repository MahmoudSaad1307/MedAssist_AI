import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileText, Copy, Check } from 'lucide-react';
import { cn } from '@/shared/utils/cn';

interface TranscriptViewProps {
  transcript: string;
  title?: string;
  className?: string;
}

export const TranscriptView: React.FC<TranscriptViewProps> = ({
  transcript,
  title = 'Narration Transcript',
  className,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(transcript);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // fallback
    }
  };

  return (
    <div
      className={cn(
        'rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 space-y-2 text-start',
        className
      )}
    >
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-2 text-xs font-bold text-[var(--text-primary)]">
          <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          <span>{title}</span>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="flex items-center gap-1 rounded-md px-2 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-card)] hover:text-[var(--text-primary)] focus-ring transition"
          aria-label={isAr ? 'نسخ النص' : 'Copy transcript to clipboard'}
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-600" />
              <span className="text-emerald-600">{isAr ? 'تم النسخ' : 'Copied'}</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              <span>{isAr ? 'نسخ' : 'Copy'}</span>
            </>
          )}
        </button>
      </div>

      <p dir="auto" className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed italic whitespace-pre-wrap">
        &ldquo;{transcript}&rdquo;
      </p>
    </div>
  );
};

