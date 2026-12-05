import React from 'react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import type { KnowledgeSearchFilters } from '../models/knowledge';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { Filter, RotateCcw } from 'lucide-react';
import { Button } from '@/shared/ui/Button';

interface SearchFiltersProps {
  filters: KnowledgeSearchFilters;
  onChange: (filters: KnowledgeSearchFilters) => void;
  onReset: () => void;
}

export const SearchFilters: React.FC<SearchFiltersProps> = ({
  filters,
  onChange,
  onReset,
}) => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const organizations = ['WHO', 'AHA', 'Egyptian Ministry of Health', 'ESC', 'BNF'];
  const topics = ['diabetes', 'hypertension', 'cardiology', 'pediatrics'];

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 space-y-3 text-start">
      <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-2">
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
          <Filter className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <span>{isAr ? 'تصفية نتائج البحث' : 'Search Refinement Filters'}</span>
        </div>

        {(filters.organization || filters.topic || filters.year_from) && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={onReset}
            leftIcon={<RotateCcw className="h-3 w-3" />}
          >
            {isAr ? 'مسح الفلاتر' : 'Clear Filters'}
          </Button>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {/* Organization Filter */}
        <div className="space-y-1">
          <label htmlFor="filter-org-select" className="text-[11px] font-semibold text-[var(--text-secondary)]">
            {isAr ? 'الجهة الطبية' : 'Organization'}
          </label>
          <Select
            value={filters.organization || 'all'}
            onValueChange={(val) =>
              onChange({ ...filters, organization: val === 'all' ? null : val })
            }
          >
            <SelectTrigger id="filter-org-select">
              <SelectValue placeholder={isAr ? 'جميع الجهات' : 'All Organizations'} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{isAr ? 'جميع الجهات' : 'All Organizations'}</SelectItem>
              {organizations.map((org) => (
                <SelectItem key={org} value={org}>
                  {org}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Topic Filter */}
        <div className="space-y-1">
          <label htmlFor="filter-topic-select" className="text-[11px] font-semibold text-[var(--text-secondary)]">
            {isAr ? 'الموضوع الطبي' : 'Clinical Topic'}
          </label>
          <Select
            value={filters.topic || 'all'}
            onValueChange={(val) =>
              onChange({ ...filters, topic: val === 'all' ? null : val })
            }
          >
            <SelectTrigger id="filter-topic-select">
              <SelectValue placeholder={isAr ? 'جميع المواضيع' : 'All Topics'} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{isAr ? 'جميع المواضيع' : 'All Topics'}</SelectItem>
              {topics.map((top) => (
                <SelectItem key={top} value={top}>
                  {top.charAt(0).toUpperCase() + top.slice(1)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Year From Filter */}
        <div className="space-y-1">
          <label htmlFor="filter-year-input" className="text-[11px] font-semibold text-[var(--text-secondary)]">
            Published From Year
          </label>
          <input
            id="filter-year-input"
            type="number"
            min={2000}
            max={2026}
            placeholder="e.g. 2022"
            value={filters.year_from || ''}
            onChange={(e) =>
              onChange({
                ...filters,
                year_from: e.target.value ? parseInt(e.target.value, 10) : null,
              })
            }
            className="w-full min-h-[44px] rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-xs text-[var(--text-primary)] focus-ring"
          />
        </div>
      </div>
    </div>
  );
};

