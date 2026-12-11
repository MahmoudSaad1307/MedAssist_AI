import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Sparkles, CheckCircle2, ArrowRight, AlertTriangle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/core/auth/auth.store';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import GenerateForm from '../components/GenerateForm';
import type { GeneratedContentItem } from '../models/education';

const GenerateContentPage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const role = user?.role ?? 'patient';
  const [generatedItems, setGeneratedItems] = useState<GeneratedContentItem[] | null>(null);
  const [generationWarnings, setGenerationWarnings] = useState<string[]>([]);

  // Guard: only doctor/admin
  if (role === 'patient') {
    return <Navigate to="/education" replace />;
  }

  const reviewerId = user?.doctor_id || user?.user_id || '';

  const handleSuccess = (items: GeneratedContentItem[], warnings?: string[]) => {
    setGeneratedItems(items);
    setGenerationWarnings(warnings ?? []);
  };

  const hasFallbackItems = Boolean(generatedItems?.some((item) => item.source === 'fallback'));
  const pendingAudioWarnings = generationWarnings.filter((w) => w.endsWith('audio_pending'));
  const otherWarnings = generationWarnings.filter((w) => !w.endsWith('audio_pending'));
  const showAiWarning = hasFallbackItems || otherWarnings.length > 0;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
        <div className="border-b border-[var(--border-default)] pb-4">
          <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]">
            <Sparkles className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            {isAr ? 'توليد محتوى تثقيفي طبي' : 'Generate Educational Content'}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'إنشاء مواد تثقيفية بلغة مبسطة للمرضى مستندة إلى مصادر قاعدة المعرفة المعتمدة. تتم صياغة المحتوى بالذكاء الاصطناعي ويخضع لمراجعة واعتماد الطبيب قبل النشر.'
              : 'Create plain-language patient education from verified knowledge base sources. Content is drafted by AI and must be reviewed by a doctor before publication.'}
          </p>
        </div>
      </ScrollAnimation>

      {/* Success state */}
      {generatedItems ? (
        <ScrollAnimation variant="fade-up" delay={150}>
          <div className="space-y-4" role="status" aria-live="polite">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800/40 dark:bg-emerald-900/20">
              <CheckCircle2 className="h-6 w-6 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'بدأ توليد المحتوى بنجاح!' : 'Content generation started!'}
                </p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  {isAr
                    ? `تم إنشاء ${generatedItems.length} عنصر كمسودة قيد الانتظار — في انتظار مراجعة واعتماد الطبيب.`
                    : `${generatedItems.length} item${generatedItems.length !== 1 ? 's' : ''} created as pending — awaiting doctor review.`}
                </p>
              </div>
            </div>

            {showAiWarning && (
              <div
                className="flex items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 dark:border-amber-700/50 dark:bg-amber-900/20"
                role="alert"
              >
                <AlertTriangle className="h-5 w-5 flex-shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
                <div className="space-y-1 text-xs text-amber-800 dark:text-amber-200">
                  <p className="font-semibold">
                    {hasFallbackItems
                      ? isAr
                        ? 'تنبيه: تعذر استخدام الذكاء الاصطناعي — تم حفظ مسودة من المصادر مباشرة'
                        : 'Warning: AI was unavailable — extractive fallback draft saved instead'
                      : isAr
                      ? 'تنبيهات أثناء التوليد'
                      : 'Generation notices'}
                  </p>
                  {otherWarnings.length > 0 && (
                    <ul className="list-disc ps-4 space-y-0.5">
                      {otherWarnings.map((w, idx) => (
                        <li key={idx}>{w}</li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}

            {pendingAudioWarnings.length > 0 && (
              <div
                className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-800/40 dark:bg-teal-900/20"
                role="status"
              >
                <Sparkles className="h-5 w-5 flex-shrink-0 text-teal-600 dark:text-teal-400 mt-0.5" aria-hidden="true" />
                <p className="text-xs text-teal-800 dark:text-teal-200">
                  {isAr
                    ? 'تم حفظ المسودات بنجاح. يتم الآن إنهاء توليد الصوت في الخلفية وسيظهر في قائمة المراجعة خلال لحظات.'
                    : 'Drafts saved. Audio narration is finishing in the background and will appear in the Review Queue shortly.'}
                </p>
              </div>
            )}

            <ul className="space-y-2" aria-label="Generated content items">
              {generatedItems.map((item) => {
                const audioPendingForItem = pendingAudioWarnings.some((w) => w.startsWith(`${item.language}:`));
                return (
                  <li
                    key={item.content_id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-3"
                  >
                    <div className="text-sm">
                      <span className="font-medium text-[var(--text-primary)] uppercase">{item.language}</span>
                      <span className="ms-2 text-xs text-[var(--text-secondary)]">{item.content_id}</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                          item.image_url
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        }`}
                      >
                        {item.image_url
                          ? isAr ? 'الصورة جاهزة' : 'Image ✓'
                          : isAr ? 'بدون صورة' : 'No Image'}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                          item.audio_url
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : audioPendingForItem
                            ? 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        }`}
                      >
                        {item.audio_url
                          ? isAr ? 'الصوت جاهز' : 'Audio ✓'
                          : audioPendingForItem
                          ? isAr ? 'جاري توليد الصوت…' : 'Audio generating…'
                          : isAr ? 'الصوت غير متاح' : 'Audio unavailable'}
                      </span>
                      {item.source === 'fallback' && (
                        <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700 dark:bg-red-900/30 dark:text-red-300">
                          {isAr ? 'بديل بدون AI' : 'Fallback (No AI)'}
                        </span>
                      )}
                      <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                        {item.review_status}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/education/review"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 focus-ring min-h-[44px]"
              >
                <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
                {isAr ? 'الانتقال إلى قائمة المراجعة' : 'Go to Review Queue'}
              </Link>
              <button
                type="button"
                onClick={() => {
                  setGeneratedItems(null);
                  setGenerationWarnings([]);
                }}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
              >
                {isAr ? 'توليد المزيد' : 'Generate More'}
              </button>
            </div>
          </div>
        </ScrollAnimation>
      ) : (
        <ScrollAnimation variant="fade-up" delay={150}>
          <GenerateForm requestedBy={reviewerId} onSuccess={handleSuccess} />
        </ScrollAnimation>
      )}
    </div>
  );
};

export default GenerateContentPage;
