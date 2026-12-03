import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square } from 'lucide-react';
import { cn } from '@/shared/utils/cn';
import {
  getSpeechRecognition,
  heardText,
  speechLang,
  speechProblem,
  speechProblemMessage,
  type SpeechLanguage,
  type SpeechProblem,
  type SpeechRecognitionLike,
} from '@/shared/utils/speech-to-text';

export interface VoiceInputButtonProps {
  /** The language the patient speaks: the page's language. */
  language: SpeechLanguage;
  /** Gets the words heard. The text box adds them to its text (see appendSpokenText). */
  onText: (spoken: string) => void;
  disabled?: boolean;
  className?: string;
}

/**
 * "Speak instead of typing" for a text box. The browser turns the voice into text and the words are added to the box,
 * where the patient can still correct them before sending. One tap listens for one sentence; Stop ends it early.
 *
 * Hidden in browsers without speech recognition (Firefox). Browsers that have it but no speech service (Vivaldi,
 * Brave) and blocked microphones get a short message instead of silence.
 */
export const VoiceInputButton: React.FC<VoiceInputButtonProps> = ({
  language,
  onText,
  disabled,
  className,
}) => {
  const [listening, setListening] = useState(false);
  const [problem, setProblem] = useState<SpeechProblem | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const isAr = language === 'ar';

  // Leaving the page (or the step) stops the microphone.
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

  const Recognition = getSpeechRecognition();
  if (!Recognition) return null;

  const startListening = () => {
    setProblem(null);
    const recognition = new Recognition();
    recognition.lang = speechLang(language);
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;
    recognition.onresult = (event) => {
      const spoken = heardText(event);
      if (spoken) onText(spoken);
    };
    recognition.onerror = (event) => setProblem(speechProblem(event.error));
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
    };
    try {
      recognition.start();
      recognitionRef.current = recognition;
      setListening(true);
    } catch {
      setProblem('unavailable');
    }
  };

  // stop() (not abort()) so the words said before tapping Stop still arrive.
  const stopListening = () => recognitionRef.current?.stop();

  let status = '';
  if (listening) status = isAr ? 'جارٍ الاستماع… تحدّث الآن' : 'Listening… speak now';
  else if (problem) status = speechProblemMessage(problem, language);

  return (
    <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5', className)}>
      <button
        type="button"
        onClick={listening ? stopListening : startListening}
        disabled={disabled}
        className={cn(
          'inline-flex h-9 items-center gap-1.5 rounded-xl px-3 text-xs font-bold transition focus-ring cursor-pointer disabled:cursor-not-allowed disabled:opacity-50',
          listening
            ? 'bg-rose-600 text-white hover:bg-rose-700'
            : 'border border-[var(--border-default)] bg-[var(--surface-subtle)] text-[var(--text-primary)] hover:border-teal-500'
        )}
      >
        {listening ? (
          <Square className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
        ) : (
          <Mic className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
        )}
        <span>
          {listening
            ? isAr
              ? 'إيقاف'
              : 'Stop'
            : isAr
              ? 'تحدّث بدلًا من الكتابة'
              : 'Speak instead of typing'}
        </span>
      </button>
      <span
        role="status"
        aria-live="polite"
        className={cn(
          'text-xs',
          problem && !listening
            ? 'text-rose-700 dark:text-rose-400'
            : 'text-[var(--text-secondary)]'
        )}
      >
        {status}
      </span>
    </div>
  );
};
