import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Mic, Square, AlertCircle } from 'lucide-react';
import {
  getSpeechRecognition,
  heardText,
  speechLang,
  speechProblem,
  speechProblemMessage,
  type SpeechProblem,
  type SpeechRecognitionLike,
} from '@/shared/utils/speech-to-text';

interface VoiceRecorderProps {
  /** The words heard, for the patient to check and correct before sending. */
  onTranscriptionComplete: (transcript: string) => void;
}

/**
 * A spoken answer. The browser turns the patient's voice into text while they talk (the same speech recognition as the
 * booking page's "Speak instead of typing"), and Stop hands the words to the editor, where the patient checks them.
 * No audio file is kept, so the answer's audio_url is null.
 *
 * It used to be a simulation: it never turned the microphone on, and sent a made-up audio address to speech to text
 * (S6), so the answer was the same sample sentence whatever the patient said, or an error with S6 on real.
 * The question hides this tab in browsers without speech recognition (Firefox).
 */
export const VoiceRecorder: React.FC<VoiceRecorderProps> = ({ onTranscriptionComplete }) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const [listening, setListening] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [heard, setHeard] = useState('');
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const heardRef = useRef('');
  const failedRef = useRef(false);

  const clock = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;

  useEffect(() => {
    if (!listening) return;
    const timer = setInterval(() => setSeconds((value) => value + 1), 1000);
    return () => clearInterval(timer);
  }, [listening]);

  // Leaving the question (or the page) turns the microphone off.
  useEffect(() => {
    const active = recognitionRef;
    return () => {
      const recognition = active.current;
      if (!recognition) return;
      recognition.onresult = null;
      recognition.onerror = null;
      recognition.onend = null;
      recognition.abort();
    };
  }, []);

  const start = () => {
    const Recognition = getSpeechRecognition();
    if (!Recognition) return;
    setProblem(null);
    setHeard('');
    setSeconds(0);
    heardRef.current = '';
    failedRef.current = false;

    const recognition = new Recognition();
    recognition.lang = speechLang(isAr ? 'ar' : 'en');
    recognition.continuous = true; // keeps listening through short pauses, until Stop
    recognition.interimResults = true; // the words show while the patient talks
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      heardRef.current = heardText(event);
      setHeard(heardRef.current);
    };
    recognition.onerror = (event) => {
      const found = speechProblem(event.error);
      if (found) {
        failedRef.current = true;
        setProblem(found);
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      const words = heardRef.current.trim();
      if (words) onTranscriptionComplete(words);
      else if (!failedRef.current) setProblem('no-speech');
    };
    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch {
      setProblem('unavailable');
    }
  };

  // stop() (not abort()) so the last words said still arrive.
  const stop = () => recognitionRef.current?.stop();

  return (
    <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-6 text-center space-y-4">
      <div className="flex flex-col items-center justify-center space-y-2">
        {listening ? (
          <div className="relative flex items-center justify-center">
            <span className="absolute inline-flex h-20 w-20 animate-ping rounded-full bg-rose-400 opacity-30" />
            <button
              type="button"
              onClick={stop}
              className="relative flex h-16 w-16 items-center justify-center rounded-full bg-rose-600 text-white shadow-md hover:bg-rose-500 focus-ring cursor-pointer"
              aria-label={isAr ? 'إيقاف التسجيل' : 'Stop recording'}
            >
              <Square className="h-6 w-6" />
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={start}
            className="flex h-16 w-16 items-center justify-center rounded-full bg-teal-600 text-white shadow-md hover:bg-teal-500 focus-ring cursor-pointer"
            aria-label={isAr ? 'بدء التسجيل' : 'Start recording'}
          >
            <Mic className="h-6 w-6" />
          </button>
        )}

        <div className="space-y-0.5">
          <p className="text-xs font-bold text-[var(--text-primary)]">
            {listening
              ? isAr
                ? `جارٍ الاستماع… (${clock})`
                : `Listening… (${clock})`
              : isAr
                ? 'اضغط وتحدّث بإجابتك'
                : 'Tap and say your answer'}
          </p>
          <p className="text-[11px] text-[var(--text-secondary)]">
            {listening
              ? isAr
                ? 'تحدّث بوضوح، ثم اضغط إيقاف عند الانتهاء.'
                : 'Speak clearly, then tap stop when you are done.'
              : isAr
                ? 'سيتحول صوتك إلى نص تراجعه وتصححه قبل الإرسال.'
                : 'Your words become text that you check and correct before sending.'}
          </p>
        </div>
      </div>

      {listening && (
        <p dir="auto" aria-live="polite" className="min-h-[1.25rem] text-sm text-[var(--text-primary)]">
          {heard || (isAr ? 'نستمع إليك…' : 'Listening for your words…')}
        </p>
      )}

      {problem && !listening && (
        <div role="alert" className="flex items-center justify-center gap-1.5 text-xs text-rose-600 dark:text-rose-400">
          <AlertCircle className="h-3.5 w-3.5 shrink-0" />
          <span>{speechProblemMessage(problem, isAr ? 'ar' : 'en')}</span>
        </div>
      )}
    </div>
  );
};
