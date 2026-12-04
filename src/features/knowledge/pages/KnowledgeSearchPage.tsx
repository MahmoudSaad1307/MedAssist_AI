import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SearchBox } from '../components/SearchBox';
import { SearchFilters } from '../components/SearchFilters';
import { PassageCard } from '../components/PassageCard';
import { NoSourcesFound } from '../components/NoSourcesFound';
import { useKnowledgeAnswer, useKnowledgeSearch } from '../api/knowledge.queries';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { BookOpen, Search, ShieldCheck, Sparkles, AlertTriangle } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { getErrorMessage } from '@/core/api/error-messages';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import type { KnowledgeSearchFilters } from '../models/knowledge';

const KnowledgeSearchPage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const defaultQ = isAr
    ? 'ماذا يعني ارتفاع تحليل السكر التراكمي HbA1c؟'
    : 'What does a high HbA1c mean?';

  const [query, setQuery] = useState(defaultQ);
  const [activeQuery, setActiveQuery] = useState(defaultQ);
  const [language, setLanguage] = useState<'ar' | 'en'>(isAr ? 'ar' : 'en');
  const [filters, setFilters] = useState<KnowledgeSearchFilters>({
    organization: null,
    topic: null,
    year_from: null,
  });

  const searchQuery = useKnowledgeSearch(
    {
      query: activeQuery,
      language,
      filters,
      top_k: 5,
    },
    Boolean(activeQuery.trim())
  );
  const answerMutation = useKnowledgeAnswer();

  const handleSearch = () => {
    if (query.trim()) {
      setActiveQuery(query.trim());
      answerMutation.reset();
    }
  };

  const handleGroundedAnswer = () => {
    const q = (query.trim() || activeQuery.trim());
    if (!q) return;
    setActiveQuery(q);
    answerMutation.mutate({ query: q, language, filters, top_k: 5 });
  };

  const handleResetFilters = () => {
    setFilters({
      organization: null,
      topic: null,
      year_from: null,
    });
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4 text-start">
        <div>
          <div className="flex items-center gap-2">
            <BookOpen className="h-5 w-5 text-teal-600 dark:text-teal-400" />
            <h1 className="text-xl font-bold text-[var(--text-primary)]">
              {isAr ? 'قاعدة المعرفة السريرية المعتمدة (RAG)' : 'Clinical Knowledge Base (RAG)'}
            </h1>
          </div>
          <p className="text-xs text-[var(--text-secondary)] mt-0.5">
            {isAr
              ? 'استرجاع دقيق من الأبحاث الطبية المعتمدة والإرشادات السريرية للمؤسسات الصحية (N1)'
              : 'Grounded vector retrieval across verified medical literature and institutional guidelines (N1)'}
          </p>
        </div>

        <div className="inline-flex items-center gap-1.5 rounded-full bg-teal-500/10 px-3 py-1 text-xs font-semibold text-teal-800 dark:text-teal-300 border border-teal-500/20">
          <ShieldCheck className="h-3.5 w-3.5" />
          <span>{isAr ? 'وضع الاقتباس الحرفي المعتمد' : 'Verbatim Citation Mode'}</span>
        </div>
      </div>
      </ScrollAnimation>

      {/* Large Search Box */}
      <ScrollAnimation variant="zoom-in" delay={100}>
      <SearchBox
        query={query}
        onChange={setQuery}
        onSearch={handleSearch}
        language={language}
        onLanguageChange={setLanguage}
        isLoading={searchQuery.isFetching}
      />
      </ScrollAnimation>

      {/* Refinement Filters */}
      <ScrollAnimation variant="fade-up" delay={150}>
      <SearchFilters
        filters={filters}
        onChange={setFilters}
        onReset={handleResetFilters}
      />
      </ScrollAnimation>

      {/* Strict Safety Protocol Banner + Grounded Answer Trigger (X1) */}
      <ScrollAnimation variant="fade-up" delay={200}>
      <div className="rounded-xl border border-teal-500/20 bg-teal-500/5 p-3 text-start text-xs text-[var(--text-secondary)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span>
            <strong>{isAr ? 'قاعدة التحقق السريري: ' : 'Clinical Verification Rule: '}</strong>
            {isAr
              ? 'الفقرات المعروضة أدناه مقتبسة حرفياً ومباشرة من وثائق الإرشادات المعتمدة. لا يتم توليد أو اختلاق أي نصوص بالذكاء الاصطناعي في هذه الواجهة.'
              : 'Passages displayed below are verbatim excerpts from ingested guideline documents. No AI text is generated or paraphrased in this interface.'}
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={handleGroundedAnswer}
          isLoading={answerMutation.isPending}
          disabled={!query.trim()}
          leftIcon={<Sparkles className="h-3.5 w-3.5 text-teal-600" />}
          className="shrink-0"
        >
          {isAr ? 'ملخص مدعوم بالمصادر (للطبيب)' : 'Grounded Answer (X1)'}
        </Button>
      </div>
      </ScrollAnimation>

      {answerMutation.isError && (
        <div className="rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700 dark:border-red-800/40 dark:bg-red-900/20 dark:text-red-300" role="alert">
          {getErrorMessage(answerMutation.error)}
        </div>
      )}

      {answerMutation.data && (
        <div className="rounded-2xl border border-teal-500/30 bg-[var(--surface-card)] p-5 space-y-3 text-start">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-bold text-[var(--text-primary)] flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-teal-600" />
              <span>{isAr ? 'إجابة موثقة للطبيب (من المصادر المسترجعة فقط)' : 'Grounded Clinician Answer (Sources Only)'}</span>
            </h2>
            {answerMutation.data.model && (
              <span className="text-[11px] font-mono text-[var(--text-muted)]">{answerMutation.data.model}</span>
            )}
          </div>
          {answerMutation.data.answerable && answerMutation.data.answer ? (
            <p className="text-sm text-[var(--text-primary)] leading-relaxed whitespace-pre-wrap">
              {answerMutation.data.answer}
            </p>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-amber-300/50 bg-amber-50/70 p-3 text-xs text-amber-800 dark:bg-amber-900/20 dark:text-amber-300">
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
              <span>
                {answerMutation.data.message || (isAr ? 'لا توجد مصادر كافية للإجابة.' : 'No reliable source found for this question.')}
              </span>
            </div>
          )}
          {answerMutation.data.citations.length > 0 && (
            <div className="flex flex-wrap gap-2 pt-1">
              {answerMutation.data.citations.map((c) => (
                <span key={c.chunk_id} className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-[11px] text-[var(--text-secondary)]">
                  [{c.chunk_id}] {c.source.title}{c.source.page ? ` (p.${c.source.page})` : ''}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Results Area */}
      <ScrollAnimation variant="fade-up" delay={250}>
      {activeQuery ? (
        <QueryBoundary
          query={searchQuery}
          errorTitle="Knowledge search encountered an error"
        >
          {(data) => {
            if (!data.answerable || data.results.length === 0) {
              return <NoSourcesFound query={activeQuery} message={data.message} />;
            }

            return (
              <div className="space-y-4 text-start">
                <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    {isAr ? `الفقرات والأدلة المطابقة (${data.results.length})` : `Relevant Passages Found (${data.results.length})`}
                  </h3>
                  <span className="text-[11px] font-mono text-[var(--text-muted)]">
                    {isAr ? 'نسبة الثقة المطابقة ≥ 50%' : 'Threshold confidence ≥ 50%'}
                  </span>
                </div>

                <div className="space-y-4">
                  {data.results.map((passage, index) => (
                    <ScrollAnimation key={passage.chunk_id} variant="fade-up" delay={index * 80}>
                      <PassageCard passage={passage} />
                    </ScrollAnimation>
                  ))}
                </div>
              </div>
            );
          }}
        </QueryBoundary>
      ) : (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-12 text-center space-y-2">
          <Search className="h-8 w-8 text-[var(--text-muted)] mx-auto" />
          <h3 className="text-sm font-bold text-[var(--text-primary)]">
            Explore Medical Knowledge
          </h3>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            Type a clinical question or guideline search term to view matching citations and evidence chunks.
          </p>
        </div>
      )}
      </ScrollAnimation>
    </div>
  );
};

export default KnowledgeSearchPage;
