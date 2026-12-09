import React from 'react';
import { CheckCircle2, XCircle, Clock, User, Calendar } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import type { ReviewStatus } from '../models/education';

interface ApprovedByBadgeProps {
  reviewStatus: ReviewStatus;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

function formatReviewDate(isoDate: string, isAr: boolean): string {
  try {
    return new Date(isoDate).toLocaleString(isAr ? 'ar-EG' : 'en-US', {
      timeZone: 'Africa/Cairo',
      dateStyle: 'medium',
      timeStyle: 'short',
    });
  } catch {
    return isoDate;
  }
}

const ApprovedByBadge: React.FC<ApprovedByBadgeProps> = ({
  reviewStatus,
  reviewedBy,
  reviewedAt,
}) => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';

  if (reviewStatus === 'pending') {
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-800/40 dark:bg-amber-900/20">
        <Clock className="h-4 w-4 text-amber-600 dark:text-amber-400 flex-shrink-0" aria-hidden="true" />
        <span className="text-xs font-medium text-amber-700 dark:text-amber-300">
          {isAr ? 'بانتظار مراجعة الطبيب' : 'Awaiting doctor review'}
        </span>
      </div>
    );
  }

  if (reviewStatus === 'rejected') {
    return (
      <div className="inline-flex items-center gap-2 rounded-lg border border-red-200 bg-red-50 px-3 py-2 dark:border-red-800/40 dark:bg-red-900/20">
        <XCircle className="h-4 w-4 text-red-600 dark:text-red-400 flex-shrink-0" aria-hidden="true" />
        <div className="text-xs">
          <span className="font-medium text-red-700 dark:text-red-300">{isAr ? 'مرفوض' : 'Rejected'}</span>
          {reviewedBy && (
            <span className="text-red-600 dark:text-red-400"> · {reviewedBy}</span>
          )}
        </div>
      </div>
    );
  }

  // approved
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-800/40 dark:bg-emerald-900/20">
      <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400 flex-shrink-0" aria-hidden="true" />
      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
        {isAr ? 'معتمد من الطبيب' : 'Approved'}
      </span>
      {reviewedBy && (
        <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
          <User className="h-3 w-3" aria-hidden="true" />
          {reviewedBy}
        </span>
      )}
      {reviewedAt && (
        <span className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400">
          <Calendar className="h-3 w-3" aria-hidden="true" />
          <time dateTime={reviewedAt}>{formatReviewDate(reviewedAt, isAr)}</time>
        </span>
      )}
    </div>
  );
};

export default ApprovedByBadge;

