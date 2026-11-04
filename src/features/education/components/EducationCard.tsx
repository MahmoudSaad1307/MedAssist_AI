import React from 'react';
import { Link } from 'react-router-dom';
import { BookOpen, Clock } from 'lucide-react';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import type { HealthcareStatus } from '@/shared/ui/StatusBadge';
import type { EducationContentSummary } from '../models/education';

interface EducationCardProps {
  item: EducationContentSummary;
}

const TOPIC_LABELS: Record<string, string> = {
  hba1c: 'HbA1c',
  diabetes: 'Diabetes',
  hypertension: 'Hypertension',
  glucose: 'Blood Glucose',
  cholesterol: 'Cholesterol',
};

function getTopicLabel(topic: string): string {
  return TOPIC_LABELS[topic.toLowerCase()] ?? topic;
}

function reviewStatusToHealthcare(status: EducationContentSummary['review_status']): HealthcareStatus {
  switch (status) {
    case 'approved': return 'approved';
    case 'pending': return 'pending';
    case 'rejected': return 'rejected';
  }
}

const EducationCard: React.FC<EducationCardProps> = ({ item }) => {
  const isRtl = item.language === 'ar';

  return (
    <article
      className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 flex flex-col gap-4 hover:border-[var(--color-primary-500)] hover:shadow-sm transition-all"
      lang={item.language}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Header */}
      <div className="flex items-start gap-3">
        <div className="flex-shrink-0 flex h-10 w-10 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400">
          <BookOpen className="h-5 w-5" aria-hidden="true" />
        </div>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold text-[var(--text-primary)] line-clamp-2 leading-snug">
            {item.title}
          </h3>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)]">
              {getTopicLabel(item.topic)}
            </span>
            <span className="inline-flex items-center rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)] uppercase">
              {item.language}
            </span>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-[var(--border-default)] mt-auto">
        <StatusBadge status={reviewStatusToHealthcare(item.review_status)} />

        <div className="flex items-center gap-3">
          <span className="flex items-center gap-1 text-xs text-[var(--text-tertiary)]">
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
            {new Date(item.updated_at).toLocaleDateString()}
          </span>
          <Link
            to={`/education/${item.content_id}`}
            className="inline-flex items-center gap-1 rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-500 focus-ring transition-colors"
            aria-label={`Open: ${item.title}`}
          >
            Open
          </Link>
        </div>
      </div>
    </article>
  );
};

export default EducationCard;

