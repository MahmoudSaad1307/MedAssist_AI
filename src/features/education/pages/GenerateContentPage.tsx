import React, { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Sparkles, CheckCircle2, ArrowRight, AlertTriangle, RotateCw, AlertCircle, ExternalLink } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/core/auth/auth.store';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import { Button } from '@/shared/ui/Button';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import GenerateForm from '../components/GenerateForm';
import ContentImage from '../components/ContentImage';
import { educationApi } from '../api/education.service';
import { useRegenerateMedia } from '../api/education.queries';
import { getErrorMessage } from '@/core/api/error-messages';
import type { EducationContent, GeneratedContentItem } from '../models/education';

const MAX_MEDIA_POLLS = 20;

const GenerateContentPage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const role = user?.role ?? 'patient';
  const [generatedItems, setGeneratedItems] = useState<GeneratedContentItem[] | null>(null);
  const [generationWarnings, setGenerationWarnings] = useState<string[]>([]);
  const [itemDetails, setItemDetails] = useState<Record<string, EducationContent>>({});
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [retryingId, setRetryingId] = useState<string | null>(null);
  const [retryErrors, setRetryErrors] = useState<Record<string, string[]>>({});
  const regenerateMedia = useRegenerateMedia();

  const reviewerId = user?.doctor_id || user?.user_id || '';
  const pendingAudioWarnings = generationWarnings.filter((w) => w.endsWith('audio_pending'));
  const otherWarnings = generationWarnings.filter((w) => !w.endsWith('audio_pending'));

  useEffect(() => {
    if (!generatedItems || generatedItems.length === 0) {
      setItemDetails({});
      setPollTimedOut(false);
      return;
    }

    let cancelled = false;
    let pollCount = 0;
    let timerId: number | undefined;

    const fetchAll = async () => {
      const results = await Promise.allSettled(
        generatedItems.map((item) =>
          educationApi.getContent({ content_id: item.content_id, audience: 'doctor' })
        )
      );
      if (cancelled) return;

      const nextMap: Record<string, EducationContent> = {};
      results.forEach((res, idx) => {
        const id = generatedItems[idx]?.content_id;
        if (id && res.status === 'fulfilled') {
          nextMap[id] = res.value;
        }
      });
      setItemDetails((prev) => ({ ...prev, ...nextMap }));

      const needsMorePolling = generatedItems.some((item) => {
        const detail = nextMap[item.content_id];
        if (!detail) return false;
        if (detail.audio?.url) return false;
        if (detail.audio_status === 'failed') return false;
        const wasPending = generationWarnings.some((w) => w === `${item.language}: audio_pending`);
        return detail.audio_status === 'generating' || (wasPending && !detail.media_error);
      });

      if (needsMorePolling && pollCount < MAX_MEDIA_POLLS) {
        pollCount += 1;
        timerId = window.setTimeout(() => {
          void fetchAll();
        }, 3000);
      } else if (needsMorePolling && pollCount >= MAX_MEDIA_POLLS) {
        setPollTimedOut(true);
      }
    };

    void fetchAll();

    return () => {
      cancelled = true;
      if (timerId !== undefined) window.clearTimeout(timerId);
    };
  }, [generatedItems, generationWarnings]);

  // Guard: only doctor/admin (placed after hooks so hook order never varies)
  if (role === 'patient') {
    return <Navigate to="/education" replace />;
  }

  const handleSuccess = (items: GeneratedContentItem[], warnings?: string[]) => {
    setItemDetails({});
    setRetryErrors({});
    setPollTimedOut(false);
    setGeneratedItems(items);
    setGenerationWarnings(warnings ?? []);
  };

  const handleRetryMedia = async (contentId: string) => {
    setRetryingId(contentId);
    setRetryErrors((prev) => ({ ...prev, [contentId]: [] }));
    try {
      const res = await regenerateMedia.mutateAsync(contentId);
      const refreshed = await educationApi
        .getContent({ content_id: contentId, audience: 'doctor' })
        .catch(() => null);
      if (refreshed) {
        setItemDetails((prev) => ({ ...prev, [contentId]: refreshed }));
      }
      if (res.warnings?.length) {
        setRetryErrors((prev) => ({ ...prev, [contentId]: res.warnings }));
      }
    } catch (err: unknown) {
      setRetryErrors((prev) => ({ ...prev, [contentId]: [getErrorMessage(err)] }));
    } finally {
      setRetryingId(null);
    }
  };

  const hasFallbackItems = Boolean(generatedItems?.some((item) => item.source === 'fallback'));
  const showAiWarning = hasFallbackItems || otherWarnings.length > 0;
  const anyStillGeneratingAudio = Boolean(
    generatedItems?.some((item) => {
      const detail = itemDetails[item.content_id];
      if (detail?.audio?.url || detail?.audio_status === 'failed') return false;
      if (pollTimedOut) return false;
      return (
        detail?.audio_status === 'generating' ||
        (!detail && pendingAudioWarnings.some((w) => w.startsWith(`${item.language}:`)))
      );
    })
  );

  return (
    <div className="mx-auto max-w-2xl space-y-6">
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

          {anyStillGeneratingAudio && (
            <div
              className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 p-4 dark:border-teal-800/40 dark:bg-teal-900/20"
              role="status"
            >
              <span className="h-4 w-4 mt-0.5 animate-spin rounded-full border-2 border-teal-600 border-t-transparent shrink-0" aria-hidden="true" />
              <p className="text-xs text-teal-800 dark:text-teal-200">
                {isAr
                  ? 'تم حفظ المسودات بنجاح. يتم الآن إنهاء توليد الصوت في الخلفية وسيظهر هنا وفي قائمة المراجعة تلقائياً.'
                  : 'Drafts saved. Audio narration is finishing in the background and will appear here and in the Review Queue automatically.'}
              </p>
            </div>
          )}

          <ul className="space-y-4" aria-label="Generated content items">
            {generatedItems.map((item) => {
              const detail = itemDetails[item.content_id];
              const imageObj = detail?.image ?? (item.image_url ? { url: item.image_url, alt_text: item.content_id } : null);
              const audioUrl = detail?.audio?.url ?? item.audio_url ?? null;
              const audioGenerating =
                !audioUrl &&
                !pollTimedOut &&
                (detail?.audio_status === 'generating' ||
                  (!detail && pendingAudioWarnings.some((w) => w.startsWith(`${item.language}:`))));
              const itemDiagnostics = [
                ...(retryErrors[item.content_id] ?? []),
                ...(detail?.media_error && !(retryErrors[item.content_id]?.length) ? [detail.media_error] : []),
              ];

              return (
                <li
                  key={item.content_id}
                  className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2 text-sm">
                      <span className="font-bold text-[var(--text-primary)] uppercase">{item.language}</span>
                      <span className="text-xs font-mono text-[var(--text-secondary)]">{item.content_id}</span>
                      {detail?.title && (
                        <span className="text-xs font-semibold text-[var(--text-primary)] truncate max-w-[240px]">
                          · {detail.title}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                          imageObj
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        }`}
                      >
                        {imageObj
                          ? isAr ? 'الصورة جاهزة' : 'Image ✓'
                          : isAr ? 'بدون صورة' : 'No Image'}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ${
                          audioUrl
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-300'
                            : audioGenerating
                            ? 'bg-teal-100 text-teal-700 dark:bg-teal-900/30 dark:text-teal-300'
                            : 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-300'
                        }`}
                      >
                        {audioUrl
                          ? isAr ? 'الصوت جاهز' : 'Audio ✓'
                          : audioGenerating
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
                  </div>

                  {imageObj && (
                    <ContentImage image={imageObj} caption={detail?.caption ?? null} />
                  )}

                  {audioUrl && (
                    <AudioPlayer
                      src={audioUrl}
                      title={detail?.title || item.content_id}
                      transcript={detail?.audio?.transcript}
                    />
                  )}

                  {itemDiagnostics.length > 0 && (
                    <div
                      role="alert"
                      className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300"
                    >
                      <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div className="space-y-0.5">
                        {itemDiagnostics.map((msg, idx) => (
                          <p key={idx} className="break-words">{msg}</p>
                        ))}
                      </div>
                    </div>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <Link
                      to={`/education/${item.content_id}`}
                      className="inline-flex items-center gap-1 text-xs font-semibold text-teal-700 dark:text-teal-300 hover:underline focus-ring rounded"
                    >
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                      {isAr ? 'معاينة المقال' : 'Preview Draft'}
                    </Link>

                    {(!imageObj || (!audioUrl && !audioGenerating)) && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        isLoading={retryingId === item.content_id}
                        onClick={() => void handleRetryMedia(item.content_id)}
                        leftIcon={<RotateCw className="h-3 w-3" />}
                      >
                        {isAr ? 'إعادة محاولة الوسائط' : 'Retry Media'}
                      </Button>
                    )}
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
                setItemDetails({});
                setRetryErrors({});
                setPollTimedOut(false);
              }}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
            >
              {isAr ? 'توليد المزيد' : 'Generate More'}
            </button>
          </div>
        </div>
      ) : (
        <ScrollAnimation variant="fade-up" delay={150}>
          <GenerateForm requestedBy={reviewerId} onSuccess={handleSuccess} />
        </ScrollAnimation>
      )}
    </div>
  );
};

export default GenerateContentPage;
