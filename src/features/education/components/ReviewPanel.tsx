import React, { useState } from 'react';
import { FileText, BookOpen, ShieldAlert, VolumeOff, RotateCw, AlertCircle, ImageOff } from 'lucide-react';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import { Button } from '@/shared/ui/Button';
import { useRegenerateMedia } from '../api/education.queries';
import { getErrorMessage } from '@/core/api/error-messages';
import ContentImage from './ContentImage';
import type { PendingReviewItem } from '../models/education';

interface ReviewPanelProps {
  item: PendingReviewItem;
  editedText: string;
  onEditedTextChange: (val: string) => void;
  editedCaption: string;
  onEditedCaptionChange: (val: string) => void;
  editedAudioTranscript: string;
  onEditedAudioTranscriptChange: (val: string) => void;
  isEditing: boolean;
}

type PanelTab = 'generated' | 'sources';

const ReviewPanel: React.FC<ReviewPanelProps> = ({
  item,
  editedText,
  onEditedTextChange,
  editedCaption,
  onEditedCaptionChange,
  editedAudioTranscript,
  onEditedAudioTranscriptChange,
  isEditing,
}) => {
  const [activeTab, setActiveTab] = useState<PanelTab>('generated');
  const [mediaWarnings, setMediaWarnings] = useState<string[]>([]);
  const regenerateMedia = useRegenerateMedia();
  const isRtl = item.language === 'ar';

  const handleRegenerateMedia = async () => {
    setMediaWarnings([]);
    try {
      const res = await regenerateMedia.mutateAsync(item.content_id);
      if (res.warnings?.length) {
        setMediaWarnings(res.warnings);
      }
    } catch {
      // handled via regenerateMedia.error
    }
  };

  const mediaDiagnostics = [
    ...(mediaWarnings.length > 0 ? mediaWarnings : item.media_error ? [item.media_error] : []),
    ...(regenerateMedia.isError ? [getErrorMessage(regenerateMedia.error)] : []),
  ];

  return (
    <div className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] overflow-hidden">
          {/* AI draft label — always visible */}
      <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2.5 dark:border-amber-800/40 dark:bg-amber-900/20">
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:bg-amber-900/40 dark:text-amber-300">
          <span className="h-1.5 w-1.5 rounded-full bg-amber-500" aria-hidden="true" />
          AI Draft — Needs Your Review
        </span>
        <span className="text-xs text-amber-600 dark:text-amber-400">
          Verify against the source passages before approving.
        </span>
      </div>

      {/* Safety screen flags (blocking / review) */}
      {item.safety_flags && item.safety_flags.length > 0 && (
        <div className="border-b border-red-200 bg-red-50/70 px-4 py-3 space-y-1.5 dark:border-red-800/40 dark:bg-red-900/20">
          <p className="text-xs font-semibold text-red-700 dark:text-red-300 flex items-center gap-1.5">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Safety Screen Findings ({item.safety_flags.length})
          </p>
          <ul className="space-y-1 text-xs text-red-700 dark:text-red-300">
            {item.safety_flags.map((flag, i) => (
              <li key={`${flag.type}-${i}`}>
                <span className="font-mono uppercase font-semibold">[{flag.severity}:{flag.type}]</span> {flag.text}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Mobile tabs */}
      <div className="flex border-b border-[var(--border-default)] lg:hidden">
        {(['generated', 'sources'] as PanelTab[]).map((tab) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`flex-1 min-h-[44px] px-4 py-2.5 text-xs font-semibold transition-colors ${
              activeTab === tab
                ? 'border-b-2 border-teal-500 text-teal-600 dark:text-teal-400'
                : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
            }`}
            aria-pressed={activeTab === tab}
          >
            {tab === 'generated' ? (
              <span className="flex items-center justify-center gap-1.5">
                <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                Generated Content
              </span>
            ) : (
              <span className="flex items-center justify-center gap-1.5">
                <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                Source Passages ({item.source_passages.length})
              </span>
            )}
          </button>
        ))}
      </div>

      {/* Desktop: side by side | Mobile: tabbed */}
      <div className="lg:grid lg:grid-cols-2 lg:divide-x lg:divide-[var(--border-default)]">
        {/* Generated content panel */}
        <div
          className={`p-4 space-y-4 ${activeTab !== 'generated' ? 'hidden lg:block' : ''}`}
          aria-label="Generated content to review"
        >
          <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide flex items-center gap-1.5">
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            Generated Content
          </h3>

          {/* Title (read-only) */}
          <div>
            <p className="mb-1 text-xs font-medium text-[var(--text-secondary)]">Title</p>
            <p
              className="text-sm font-semibold text-[var(--text-primary)]"
              lang={item.language}
              dir={isRtl ? 'rtl' : 'ltr'}
            >
              {item.title}
            </p>
          </div>

          {/* Text */}
          <div>
            <label
              htmlFor={`text-${item.content_id}`}
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Explanation Text
            </label>
            {isEditing ? (
              <textarea
                id={`text-${item.content_id}`}
                value={editedText}
                onChange={(e) => onEditedTextChange(e.target.value)}
                rows={8}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring resize-y"
                lang={item.language}
                dir={isRtl ? 'rtl' : 'ltr'}
                aria-label="Edit explanation text"
              />
            ) : (
              <div
                className="text-sm text-[var(--text-primary)] whitespace-pre-wrap leading-relaxed"
                lang={item.language}
                dir={isRtl ? 'rtl' : 'ltr'}
              >
                {editedText}
              </div>
            )}
          </div>

          {/* Illustrated Card Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                {isRtl ? 'البطاقة المصورة' : 'Illustrated Card'}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                isLoading={regenerateMedia.isPending}
                onClick={handleRegenerateMedia}
                leftIcon={<RotateCw className="h-3 w-3" />}
              >
                {item.image && item.audio_url
                  ? isRtl ? 'إعادة توليد الوسائط' : 'Regenerate Media'
                  : isRtl ? 'توليد الصورة والصوت' : 'Generate Media'}
              </Button>
            </div>
            {item.image ? (
              <ContentImage image={item.image} caption={editedCaption || item.caption} />
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2.5">
                <ImageOff className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
                <p className="text-xs text-[var(--text-secondary)]">
                  {isRtl ? 'البطاقة المصورة غير متاحة بعد.' : 'Illustrated card not yet available.'}
                </p>
              </div>
            )}
          </div>

          {mediaDiagnostics.length > 0 && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {isRtl ? 'سبب تعذر توليد الوسائط:' : 'Media generation diagnostic:'}
                </p>
                {mediaDiagnostics.map((msg, idx) => (
                  <p key={idx} className="break-words">{msg}</p>
                ))}
              </div>
            </div>
          )}

          {/* Caption */}
          {(item.caption !== null || isEditing) && (
            <div>
              <label
                htmlFor={`caption-${item.content_id}`}
                className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
              >
                Image Caption
              </label>
              {isEditing ? (
                <input
                  id={`caption-${item.content_id}`}
                  type="text"
                  value={editedCaption}
                  onChange={(e) => onEditedCaptionChange(e.target.value)}
                  className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring"
                  lang={item.language}
                  dir={isRtl ? 'rtl' : 'ltr'}
                  aria-label="Edit image caption"
                />
              ) : (
                <p className="text-sm text-[var(--text-secondary)] italic">{editedCaption || '—'}</p>
              )}
            </div>
          )}

          {/* Audio Player Preview */}
          <div className="space-y-1.5">
            <p className="text-xs font-medium text-[var(--text-secondary)]">
              {isRtl ? 'التلاوة الصوتية' : 'Audio Narration'}
            </p>
            {item.audio_url ? (
              <AudioPlayer
                src={item.audio_url}
                title={item.title}
                transcript={editedAudioTranscript}
              />
            ) : item.audio_status === 'generating' ? (
              <div className="flex items-center gap-2 rounded-lg border border-teal-500/30 bg-teal-500/10 px-3 py-2.5">
                <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-teal-600 border-t-transparent" aria-hidden="true" />
                <p className="text-xs text-teal-800 dark:text-teal-200">
                  {isRtl ? 'جاري توليد الملف الصوتي في الخلفية…' : 'Generating audio narration in background…'}
                </p>
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2.5">
                <VolumeOff className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
                <p className="text-xs text-[var(--text-secondary)]">
                  {isRtl ? 'الملف الصوتي غير متاح بعد.' : 'Audio file not yet available.'}
                </p>
              </div>
            )}
          </div>

          {/* Audio transcript */}
          <div>
            <label
              htmlFor={`transcript-${item.content_id}`}
              className="mb-1 block text-xs font-medium text-[var(--text-secondary)]"
            >
              Audio Transcript
            </label>
            {isEditing ? (
              <textarea
                id={`transcript-${item.content_id}`}
                value={editedAudioTranscript}
                onChange={(e) => onEditedAudioTranscriptChange(e.target.value)}
                rows={4}
                className="w-full rounded-lg border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring resize-y"
                lang={item.language}
                dir={isRtl ? 'rtl' : 'ltr'}
                aria-label="Edit audio transcript"
              />
            ) : (
              <p
                className="text-sm text-[var(--text-secondary)] italic leading-relaxed"
                lang={item.language}
                dir={isRtl ? 'rtl' : 'ltr'}
              >
                {editedAudioTranscript}
              </p>
            )}
          </div>
        </div>

        {/* Source passages panel */}
        <div
          className={`p-4 space-y-3 bg-[var(--surface-subtle)] ${activeTab !== 'sources' ? 'hidden lg:block' : ''}`}
          aria-label="Source passages used to generate content"
        >
          <h3 className="text-xs font-semibold text-[var(--text-secondary)] uppercase tracking-wide flex items-center gap-1.5">
            <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
            Source Passages ({item.source_passages.length})
          </h3>
          <p className="text-xs text-[var(--text-secondary)]">
            These are the exact passages the AI used. Verify the generated text against them.
          </p>

          {item.source_passages.length === 0 ? (
            <p className="text-xs text-[var(--text-tertiary)] italic">No source passages available.</p>
          ) : (
            <ul className="space-y-3" aria-label="Source passages">
              {item.source_passages.map((passage, idx) => (
                <li
                  key={passage.chunk_id}
                  className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] p-3 space-y-2"
                >
                  <p className="text-xs font-medium text-[var(--text-secondary)]">
                    Passage {idx + 1} · {passage.source.organization}, {passage.source.year}
                    {passage.source.page !== null && `, p. ${passage.source.page}`}
                  </p>
                  <p className="text-xs text-[var(--text-primary)] leading-relaxed">
                    "{passage.text}"
                  </p>
                  <p className="text-xs text-[var(--text-tertiary)] truncate">{passage.source.title}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
};

export default ReviewPanel;

