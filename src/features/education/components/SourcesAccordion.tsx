import React from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import {
  Accordion,
  AccordionItem,
  AccordionTrigger,
  AccordionContent,
} from '@/shared/ui/Accordion';
import type { DocumentSource } from '@/features/knowledge/models/knowledge';

interface SourcesAccordionProps {
  sources: DocumentSource[];
  language?: 'ar' | 'en';
}

const SourcesAccordion: React.FC<SourcesAccordionProps> = ({ sources, language = 'en' }) => {
  const isRtl = language === 'ar';
  const label = language === 'ar' ? `المصادر (${sources.length})` : `Sources (${sources.length})`;

  return (
    <Accordion type="single" collapsible>
      <AccordionItem value="sources" className="border border-[var(--border-default)] rounded-xl overflow-hidden border-b-0">
        <AccordionTrigger
          className="px-4"
          aria-label={language === 'ar' ? 'عرض المصادر العلمية' : 'View medical sources'}
        >
          <span className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-teal-600 dark:text-teal-400 flex-shrink-0" aria-hidden="true" />
            <span dir={isRtl ? 'rtl' : 'ltr'} lang={language}>{label}</span>
          </span>
        </AccordionTrigger>
        <AccordionContent className="px-4 pb-4">
          <ul className="space-y-3" aria-label={language === 'ar' ? 'قائمة المصادر' : 'List of sources'}>
            {sources.map((src, idx) => (
              <li
                key={`${src.document_id}-${idx}`}
                className="rounded-lg bg-[var(--surface-subtle)] p-3 text-xs space-y-1"
              >
                <p className="font-semibold text-[var(--text-primary)] line-clamp-2">{src.title}</p>
                <div className="flex flex-wrap gap-x-3 gap-y-1 text-[var(--text-secondary)]">
                  <span>{src.organization}</span>
                  <span>·</span>
                  <span>{src.year}</span>
                  {src.page !== null && (
                    <>
                      <span>·</span>
                      <span>{language === 'ar' ? `ص. ${src.page}` : `p. ${src.page}`}</span>
                    </>
                  )}
                  {src.topic && (
                    <>
                      <span>·</span>
                      <span className="capitalize">{src.topic}</span>
                    </>
                  )}
                </div>
                {src.url && (
                  <a
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-teal-600 dark:text-teal-400 hover:underline focus-ring rounded"
                  >
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    {language === 'ar' ? 'عرض المصدر' : 'View source'}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
};

export default SourcesAccordion;

