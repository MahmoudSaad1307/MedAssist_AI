import React from 'react';
import { useTranslation } from 'react-i18next';
import type { TrendDirection } from '../models/followup';
import { TrendingUp, TrendingDown, MoveRight, HelpCircle } from 'lucide-react';

interface TrendBadgeProps {
  trend: TrendDirection;
}

export const TrendBadge: React.FC<TrendBadgeProps> = ({ trend }) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  switch (trend) {
    case 'improving':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 border border-emerald-500/20">
          <TrendingUp className="h-3.5 w-3.5" />
          <span>{isAr ? 'تتحسن' : 'Improving'}</span>
        </span>
      );
    case 'worsening':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/10 px-2.5 py-0.5 text-xs font-semibold text-rose-700 dark:text-rose-300 border border-rose-500/20">
          <TrendingDown className="h-3.5 w-3.5" />
          <span>{isAr ? 'تسوء' : 'Worsening'}</span>
        </span>
      );
    case 'same':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-500/10 px-2.5 py-0.5 text-xs font-semibold text-blue-700 dark:text-blue-300 border border-blue-500/20">
          <MoveRight className="h-3.5 w-3.5" />
          <span>{isAr ? 'مستقرة / كما هي' : 'Stable / Same'}</span>
        </span>
      );
    case 'unknown':
    default:
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:text-slate-300 border border-slate-500/20">
          <HelpCircle className="h-3.5 w-3.5" />
          <span>{isAr ? 'غير معروف' : 'Unknown'}</span>
        </span>
      );
  }
};

