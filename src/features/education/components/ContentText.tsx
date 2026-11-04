import React from 'react';
import { FileText } from 'lucide-react';

interface ContentTextProps {
  text: string;
  language: 'ar' | 'en';
  /** Label shown above the text to indicate provenance (not AI-generated label, but sourced) */
  sourceLabel?: string;
}

const ContentText: React.FC<ContentTextProps> = ({
  text,
  language,
  sourceLabel = 'Written from verified medical sources',
}) => {
  const isRtl = language === 'ar';
  const paragraphs = text.split('\n\n').filter(Boolean);

  return (
    <section aria-label="Educational content text">
      {/* Source provenance notice */}
      <div className="mb-4 flex items-center gap-2 rounded-lg bg-teal-500/8 border border-teal-500/20 px-3 py-2">
        <FileText className="h-4 w-4 flex-shrink-0 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        <p className="text-xs text-teal-700 dark:text-teal-300 font-medium">{sourceLabel}</p>
      </div>

      {/* Text body */}
      <div
        className="space-y-4 text-sm leading-relaxed text-[var(--text-primary)]"
        lang={language}
        dir={isRtl ? 'rtl' : 'ltr'}
      >
        {paragraphs.map((para, idx) => (
          <p key={idx}>{para}</p>
        ))}
      </div>
    </section>
  );
};

export default ContentText;

