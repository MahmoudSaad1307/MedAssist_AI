import React, { useState, useEffect } from 'react';
import { Mic, Square, Loader2, AlertCircle } from 'lucide-react';
import { useTranscribeAudio } from '../api/followups.queries';
import { useDevStore } from '@/dev/dev-store';
import { getErrorMessage } from '@/core/api/error-messages';

interface VoiceRecorderProps {
  onTranscriptionComplete: (transcript: string, audioUrl: string) => void;
}

export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({
  onTranscriptionComplete,
}) => {
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [errorText, setErrorText] = useState<string | null>(null);

  const { language } = useDevStore();
  const isAr = language === 'ar';
  // mm:ss, so 12 seconds reads 00:12 (it used to read 00:012).
  const recordedClock = `${String(Math.floor(duration / 60)).padStart(2, '0')}:${String(duration % 60).padStart(2, '0')}`;
  const transcribeMutation = useTranscribeAudio();

  useEffect(() => {
    let timer: NodeJS.Timeout | null = null;
    if (isRecording) {
      timer = setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setDuration(0);
    }
    return () => {
      if (timer) clearInterval(timer);
    };
  }, [isRecording]);

  const handleStartRecording = () => {
    setErrorText(null);
    setIsRecording(true);
  };

  const handleStopRecording = async () => {
    setIsRecording(false);
    try {
      const mockAudioUrl = 'https://example.local/audio/answer_q2.wav';
      const result = await transcribeMutation.mutateAsync({
        audio_url: mockAudioUrl,
        language: language === 'ar' ? 'ar' : 'en',
      });

      onTranscriptionComplete(result.transcript, mockAudioUrl);
    } catch (err: unknown) {
      setErrorText(getErrorMessage(err));
    }
  };

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-6 text-center space-y-4">
      <div className="flex flex-col items-center justify-center space-y-2">
        {isRecording ? (
          <div className="relative flex items-center justify-center">
            <span className="absolute inline-flex h-20 w-20 animate-ping rounded-full bg-rose-400 opacity-30" />
            <button
              type="button"
              onClick={handleStopRecording}
              className="relative flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-500 focus-ring cursor-pointer"
              aria-label={isAr ? 'إيقاف التسجيل' : 'Stop recording voice message'}
            >
              <Square className="h-6 w-6" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            disabled={transcribeMutation.isPending}
            onClick={handleStartRecording}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-600 text-white shadow-md hover:bg-teal-500 focus-ring cursor-pointer disabled:opacity-50"
            aria-label={isAr ? 'بدء التسجيل' : 'Start recording voice response'}
          >
            {transcribeMutation.isPending ? (
              <Loader2 className="h-6 w-6 animate-spin" />
            ) : (
              <Mic className="h-6 w-6" />
            )}
          </button>
        )}

        <div className="space-y-0.5">
          <p className="text-xs font-bold text-[var(--text-primary)]">
            {isRecording
              ? isAr
                ? `جارٍ التسجيل… (${recordedClock})`
                : `Recording... (${recordedClock})`
              : transcribeMutation.isPending
                ? isAr
                  ? 'جارٍ تحويل صوتك إلى نص…'
                  : 'Turning your voice into text...'
                : isAr
                  ? 'اضغط لتسجيل إجابتك صوتيًا'
                  : 'Tap to record voice answer'}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isRecording
              ? isAr
                ? 'تحدث بوضوح، ثم اضغط إيقاف عند الانتهاء.'
                : 'Speak clearly into your microphone, tap stop when finished.'
              : isAr
                ? 'سيتحول صوتك إلى نص يمكنك تعديله.'
                : 'Your voice will be turned into text that you can edit.'}
          </p>
        </div>
      </div>

      {errorText && (
        <div className="flex items-center justify-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}
    </div>
  );
};
