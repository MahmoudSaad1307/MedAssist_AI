import React from 'react';
import { useParams, Link } from 'react-router-dom';
import { ArrowLeft, BookOpen, Lock } from 'lucide-react';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { useEducationContent } from '../api/education.queries';
import ContentText from '../components/ContentText';
import ContentImage from '../components/ContentImage';
import ContentAudio from '../components/ContentAudio';
import SourcesAccordion from '../components/SourcesAccordion';
import ApprovedByBadge from '../components/ApprovedByBadge';
import LanguageToggle from '../components/LanguageToggle';
import type { Audience } from '../models/education';

const EducationDetailPage: React.FC = () => {
  const { contentId } = useParams<{ contentId: string }>();
  const { user } = useAuthStore();
  const appLang = usePreferencesStore((state) => state.language);
  const role = user?.role ?? 'patient';

  const audience: Audience = role === 'patient' ? 'patient' : 'doctor';

  const query = useEducationContent(
    { content_id: contentId ?? '', audience },
    Boolean(contentId)
  );

  // Handle content-not-approved specially for patients
  const errorCode = query.isError && query.error
    ? (query.error as unknown as { code?: string }).code
    : undefined;

  const isNotApproved = errorCode === 'CONTENT_NOT_APPROVED';
  const isNotFound = errorCode === 'CONTENT_NOT_FOUND';

  if (isNotApproved) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20 text-center" role="alert">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400">
          <Lock className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">Content Not Yet Available</h1>
        <p className="max-w-sm text-sm text-[var(--text-secondary)]">
          This educational content is awaiting doctor review and has not been approved for patients yet. Please check back later.
        </p>
        <Link
          to="/education"
          className="inline-flex items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-500 focus-ring"
        >
          <BookOpen className="h-4 w-4" aria-hidden="true" />
          Back to Library
        </Link>
      </div>
    );
  }

  if (isNotFound) {
    return (
      <div className="flex flex-col items-center justify-center gap-4 py-20 text-center" role="alert">
        <div className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--surface-subtle)] text-[var(--text-tertiary)]">
          <BookOpen className="h-7 w-7" aria-hidden="true" />
        </div>
        <h1 className="text-lg font-bold text-[var(--text-primary)]">Content Not Found</h1>
        <p className="max-w-sm text-sm text-[var(--text-secondary)]">
          This educational article does not exist or has been removed.
        </p>
        <Link
          to="/education"
          className="inline-flex items-center gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to Library
        </Link>
      </div>
    );
  }

  return (
    <QueryBoundary query={query} errorTitle="Could not load content">
      {(content) => {
        const isRtl = content.language === 'ar';

        return (
          <article
            className="mx-auto max-w-2xl px-4 sm:px-6 py-10 space-y-8"
            lang={content.language}
            dir={isRtl ? 'rtl' : 'ltr'}
          >
            {/* Back navigation */}
            <nav aria-label="Breadcrumb">
              <Link
                to="/education"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] focus-ring rounded"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" style={{ transform: isRtl ? 'scaleX(-1)' : undefined }} />
                Education Library
              </Link>
            </nav>

            {/* Title + meta */}
            <header className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <span className="rounded-md bg-teal-500/10 px-2.5 py-0.5 text-xs font-medium text-teal-700 dark:text-teal-300 capitalize">
                  {content.topic}
                </span>
                <span className="rounded-md bg-[var(--surface-subtle)] px-2.5 py-0.5 text-xs font-medium text-[var(--text-secondary)] uppercase">
                  {content.language}
                </span>
              </div>
              <h1 className="text-2xl font-bold text-[var(--text-primary)] leading-snug">
                {content.title}
              </h1>

              {/* Approval badge */}
              <ApprovedByBadge
                reviewStatus={content.review_status}
                reviewedBy={content.reviewed_by}
                reviewedAt={content.reviewed_at}
              />

              {/* Language toggle */}
              {content.translations.length > 0 && (
                <LanguageToggle
                  currentLanguage={content.language}
                  translations={content.translations}
                />
              )}
            </header>

            {/* Image */}
            {content.image && (
              <ContentImage image={content.image} caption={content.caption} />
            )}

            {/* Text body */}
            <ContentText text={content.text} language={content.language} />

            {/* Audio + transcript */}
            <ContentAudio audio={content.audio} language={content.language} title={content.title} />

            {/* Sources accordion */}
            <SourcesAccordion sources={content.sources} language={content.language} />

            {/* Doctor actions */}
            {(role === 'doctor' || role === 'admin') && content.review_status === 'pending' && (
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800/40 dark:bg-amber-900/20">
                <p className="text-xs font-semibold text-amber-700 dark:text-amber-300 mb-2">
                  This content is pending review.
                </p>
                <Link
                  to="/education/review"
                  className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300 underline hover:no-underline focus-ring rounded"
                >
                  Open Review Queue
                </Link>
              </div>
            )}

            {/* Footer info */}
            <footer className="border-t border-[var(--border-default)] pt-4">
              <p className="text-xs text-[var(--text-tertiary)]">
                Last updated: <time dateTime={content.updated_at}>{new Date(content.updated_at).toLocaleDateString(appLang === 'ar' ? 'ar-EG' : 'en-US', { dateStyle: 'long' })}</time>
              </p>
            </footer>
          </article>
        );
      }}
    </QueryBoundary>
  );
};

export default EducationDetailPage;
