import React from 'react';
import { AudioPlayer } from '@/shared/ui/AudioPlayer';
import { TranscriptView } from '@/shared/ui/TranscriptView';
import { formatBilingualMedicineTranscript } from '@/shared/utils/bilingual-medicine';
import { VolumeOff } from 'lucide-react';

interface ContentAudioProps {
  audio: { url: string | null; transcript: string };
  language: 'ar' | 'en';
  title?: string;
}

const ContentAudio: React.FC<ContentAudioProps> = ({ audio, language, title }) => {
  const isRtl = language === 'ar';
  const transcriptTitle = language === 'ar' ? 'النص المكتوب للصوت' : 'Audio Narration Transcript';

  return (
    <section
      aria-label={language === 'ar' ? 'الصوت والنص' : 'Audio narration and transcript'}
      className="space-y-4"
      lang={language}
      dir={isRtl ? 'rtl' : 'ltr'}
    >
      {/* Audio player — only if URL is available */}
      {audio.url ? (
        <AudioPlayer src={audio.url} transcript={audio.transcript} title={title} />
      ) : (
        <div className="flex items-center gap-2 rounded-lg border border-dashed border-[var(--border-default)] bg-[var(--surface-subtle)] px-4 py-3">
          <VolumeOff className="h-4 w-4 text-[var(--text-tertiary)]" aria-hidden="true" />
          <p className="text-xs text-[var(--text-secondary)]">
            {language === 'ar' ? 'الملف الصوتي غير متاح بعد.' : 'Audio file not yet available.'}
          </p>
        </div>
      )}

      {/* Transcript — always visible per accessibility rules */}
      <TranscriptView
        transcript={formatBilingualMedicineTranscript(audio.transcript)}
        title={transcriptTitle}
      />
    </section>
  );
};

export default ContentAudio;

