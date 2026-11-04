import React from 'react';
import { ShieldAlert, BookX } from 'lucide-react';

interface NoSourcesFoundProps {
  query: string;
  message?: string | null;
}

export const NoSourcesFound: React.FC<NoSourcesFoundProps> = ({
  query,
  message = 'No reliable source found for this question',
}) => {
  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-8 text-center space-y-4 max-w-xl mx-auto text-start">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
        <BookX className="h-7 w-7" />
      </div>

      <div className="space-y-1.5 text-center">
        <h3 className="text-base font-bold text-[var(--text-primary)]">
          {message}
        </h3>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          The knowledge base does not contain verified clinical literature with sufficient similarity to answer:
          <span className="block font-semibold text-[var(--text-primary)] mt-1 italic">
            &ldquo;{query}&rdquo;
          </span>
        </p>
      </div>

      {/* Safety Policy Notice */}
      <div className="flex items-start gap-2.5 rounded-xl bg-[var(--surface-card)] p-3.5 border border-amber-500/20 text-xs text-[var(--text-secondary)]">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-0.5">
          <span className="font-bold text-[var(--text-primary)]">
            Clinical Safety Protocol: Decline Instead of Guessing
          </span>
          <p className="text-[11px] leading-relaxed">
            MedAssist AI strictly refuses to improvise answers or hallucinate medical explanations without grounded, published guidelines in the repository.
          </p>
        </div>
      </div>
    </div>
  );
};

