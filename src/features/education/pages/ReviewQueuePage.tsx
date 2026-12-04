import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { CheckSquare, Inbox, Filter } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useAuthStore } from '@/core/auth/auth.store';
import { useDevStore } from '@/dev/dev-store';
import { usePendingReviews } from '../api/education.queries';
import ReviewPanel from '../components/ReviewPanel';
import ReviewActions from '../components/ReviewActions';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import type { ContentLanguage, PendingReviewItem } from '../models/education';

interface ReviewItemState {
  isEditing: boolean;
  editedText: string;
  editedCaption: string;
  editedAudioTranscript: string;
  approved: boolean;
}

const ReviewQueuePage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const { role: devRole } = useDevStore();
  const role = user?.role ?? devRole;
  const [langFilter, setLangFilter] = useState<ContentLanguage | ''>('');
  const [itemStates, setItemStates] = useState<Record<string, ReviewItemState>>({});

  const req = {
    language: (langFilter as ContentLanguage) || null,
    limit: 50,
  };

  const query = usePendingReviews(req);
  const reviewerId = user?.doctor_id || user?.user_id || 'doc_003';

  // Guard: doctor only (matches backend N10 & S4 education_content RBAC)
  if (role !== 'doctor') {
    return <Navigate to="/education" replace />;
  }

  function getItemState(item: PendingReviewItem): ReviewItemState {
    return (
      itemStates[item.content_id] ?? {
        isEditing: false,
        editedText: item.text,
        editedCaption: item.caption ?? '',
        editedAudioTranscript: item.audio_transcript,
        approved: false,
      }
    );
  }

  function updateItemState(contentId: string, patch: Partial<ReviewItemState>) {
    setItemStates((prev) => ({
      ...prev,
      [contentId]: { ...getItemState({ content_id: contentId } as PendingReviewItem), ...patch },
    }));
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
          <div>
            <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]">
              <CheckSquare className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              {isAr ? 'قائمة مراجعة الطبيب' : 'Doctor Review Queue'}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {isAr
                ? 'مسودات المحتوى التثقيفي المصاغة بالذكاء الاصطناعي في انتظار مراجعتك واعتمادك. معروضة من الأقدم إلى الأحدث.'
                : 'AI-drafted education content pending your review. All items shown oldest first.'}
            </p>
          </div>

          {/* Language filter */}
          <div className="flex items-center gap-2">
            <Filter className="h-4 w-4 text-[var(--text-secondary)] flex-shrink-0" aria-hidden="true" />
            <label htmlFor="lang-filter" className="sr-only">Filter by language</label>
            <select
              id="lang-filter"
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value as ContentLanguage | '')}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)] focus-ring min-h-[44px]"
            >
              <option value="">{isAr ? 'جميع اللغات' : 'All Languages'}</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </div>
        </div>
      </ScrollAnimation>

      <ScrollAnimation variant="fade-up" delay={150}>
        <QueryBoundary
          query={query}
          isEmpty={(data) => data.items.length === 0}
          emptyTitle={isAr ? 'قائمة المراجعة فارغة' : 'Review Queue Empty'}
          emptyDescription={
            isAr
              ? 'لا يوجد محتوى في انتظار المراجعة حالياً. قم بتوليد محتوى تثقيفي جديد لتعبئة هذه القائمة.'
              : 'No content is waiting for review. Generate new educational content to populate this queue.'
          }
          errorTitle={isAr ? 'تعذر تحميل قائمة المراجعة' : 'Could not load review queue'}
        >
          {(data) => {
            const pendingItems = data.items.filter(
              (item) => !itemStates[item.content_id]?.approved
            );

            if (pendingItems.length === 0 && data.items.length > 0) {
              return (
                <div className="flex flex-col items-center gap-3 py-16 text-center" role="status" aria-live="polite">
                  <div className="flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-400">
                    <CheckSquare className="h-7 w-7" aria-hidden="true" />
                  </div>
                  <h2 className="text-base font-semibold text-[var(--text-primary)]">
                    {isAr ? 'تم الانتهاء من المراجعة!' : 'All caught up!'}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)] max-w-xs">
                    {isAr
                      ? 'لقد راجعت جميع العناصر المعلقة في هذه الجلسة. أعد التحميل للتحقق من أي طلبات جديدة.'
                      : "You've reviewed all pending items in this session. Reload to check for new submissions."}
                  </p>
                </div>
              );
            }

            return (
              <div className="space-y-8">
                <p className="text-xs text-[var(--text-secondary)]">
                  {isAr
                    ? `${pendingItems.length} عنصر قيد المراجعة`
                    : `${pendingItems.length} item${pendingItems.length !== 1 ? 's' : ''} pending review`}
                </p>

                {pendingItems.map((item, index) => {
                  const state = getItemState(item);
                  const isRtl = item.language === 'ar';

                  return (
                    <ScrollAnimation key={item.content_id} variant="fade-up" delay={index * 100}>
                      <section
                        className="space-y-4 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 sm:p-6"
                        aria-label={`Review item: ${item.title}`}
                        lang={item.language}
                        dir={isRtl ? 'rtl' : 'ltr'}
                      >
                        {/* Item header */}
                        <div className="flex flex-wrap items-start gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1">
                              <span className="rounded-md bg-teal-500/10 px-2 py-0.5 text-xs font-medium text-teal-700 dark:text-teal-300 capitalize">
                                {item.topic}
                              </span>
                              <span className="rounded-md bg-[var(--surface-subtle)] px-2 py-0.5 text-xs font-medium text-[var(--text-secondary)] uppercase">
                                {item.language}
                              </span>
                              <span className="text-xs text-[var(--text-tertiary)]">
                                {item.content_id}
                              </span>
                            </div>
                            <h2 className="text-sm font-semibold text-[var(--text-primary)]">{item.title}</h2>
                            <p className="text-xs text-[var(--text-tertiary)] mt-0.5">
                              <Inbox className="inline h-3 w-3 me-1" aria-hidden="true" />
                              Submitted <time dateTime={item.created_at}>{new Date(item.created_at).toLocaleString()}</time>
                            </p>
                          </div>
                        </div>

                        {/* Review Panel (side-by-side desktop / tabbed mobile) */}
                        <ReviewPanel
                          item={item}
                          editedText={state.editedText}
                          onEditedTextChange={(val) => updateItemState(item.content_id, { editedText: val })}
                          editedCaption={state.editedCaption}
                          onEditedCaptionChange={(val) => updateItemState(item.content_id, { editedCaption: val })}
                          editedAudioTranscript={state.editedAudioTranscript}
                          onEditedAudioTranscriptChange={(val) => updateItemState(item.content_id, { editedAudioTranscript: val })}
                          isEditing={state.isEditing}
                        />

                        {/* Review Actions */}
                        <div className="border-t border-[var(--border-default)] pt-4">
                          <ReviewActions
                            contentId={item.content_id}
                            reviewerId={reviewerId}
                            editedFields={{
                              text: state.editedText,
                              caption: state.editedCaption,
                              audio_transcript: state.editedAudioTranscript,
                            }}
                            isEditing={state.isEditing}
                            onToggleEdit={() =>
                              updateItemState(item.content_id, { isEditing: !state.isEditing })
                            }
                            onApproved={() =>
                              updateItemState(item.content_id, { approved: true, isEditing: false })
                            }
                          />
                        </div>
                      </section>
                    </ScrollAnimation>
                  );
                })}
              </div>
            );
          }}
        </QueryBoundary>
      </ScrollAnimation>
    </div>
  );
};

export default ReviewQueuePage;
