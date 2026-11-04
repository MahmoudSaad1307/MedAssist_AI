import React from 'react';
import { Search, X } from 'lucide-react';
import { Button } from '@/shared/ui/Button';

interface SearchBoxProps {
  query: string;
  onChange: (val: string) => void;
  onSearch: () => void;
  language: 'ar' | 'en';
  onLanguageChange: (lang: 'ar' | 'en') => void;
  isLoading?: boolean;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  query,
  onChange,
  onSearch,
  language,
  onLanguageChange,
  isLoading = false,
}) => {
  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch();
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-3 text-start">
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
        {/* Main Search Input */}
        <div className="relative flex-1">
          <div className="pointer-events-none absolute start-4 top-1/2 -translate-y-1/2 text-[var(--text-muted)]">
            <Search className="h-5 w-5" />
          </div>

          <input
            type="text"
            value={query}
            maxLength={500}
            onChange={(e) => onChange(e.target.value)}
            placeholder={
              language === 'ar'
                ? 'ابحث في المراجع الطبية المعتمدة (مثال: ما هو الهيموجلوبين السكري؟)'
                : 'Search verified clinical guidelines (e.g. What does a high HbA1c mean?)...'
            }
            className="w-full min-h-[50px] rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-12 pe-10 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus-ring shadow-xs transition"
          />

          {query && (
            <button
              type="button"
              onClick={() => onChange('')}
              className="absolute end-3.5 top-1/2 -translate-y-1/2 rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-ring"
              aria-label="Clear search query"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Language selector toggle */}
        <div className="flex rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-1 shrink-0">
          <button
            type="button"
            onClick={() => onLanguageChange('en')}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition focus-ring ${
              language === 'en'
                ? 'bg-teal-600 text-white shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            English
          </button>
          <button
            type="button"
            onClick={() => onLanguageChange('ar')}
            className={`rounded-lg px-3 py-2 text-xs font-semibold transition focus-ring ${
              language === 'ar'
                ? 'bg-teal-600 text-white shadow-2xs'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
          >
            العربية
          </button>
        </div>

        {/* Submit Button */}
        <Button
          type="submit"
          variant="primary"
          isLoading={isLoading}
          disabled={!query.trim()}
          className="min-h-[50px] px-6 rounded-2xl"
        >
          Search Library
        </Button>
      </div>

      <div className="flex items-center justify-between text-[11px] text-[var(--text-muted)] px-2">
        <span>Queries search exact vector passages with confidence scoring (N1)</span>
        <span>{query.length}/500 chars</span>
      </div>
    </form>
  );
};

