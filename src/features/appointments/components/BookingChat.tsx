import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, ArrowLeft, Bot, Send } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { VoiceInputButton } from '@/shared/ui/VoiceInputButton';
import { appendSpokenText } from '@/shared/utils/speech-to-text';
import { cn } from '@/shared/utils/cn';
import { getErrorMessage } from '@/core/api/error-messages';
import { useParseIntent } from '../api/appointments.queries';
import {
  FOLLOW_UPS,
  answerRoom,
  isNotUnderstood,
  nextFollowUp,
  withAnswer,
  type ChatLanguage,
  type FollowUp,
  type QuickReply,
} from '../models/booking-chat';
import { clinicToday } from '../models/clinic-dates';
import type { ParseIntentResponse } from '../models/appointment';

interface BookingChatProps {
  /** What the patient wrote first. */
  firstMessage: string;
  /** What M1 made of it, or null when it found no day and no time. */
  result: ParseIntentResponse | null;
  /** The first thing to ask. */
  question: FollowUp;
  /** Not to be asked again: the first question, and the doctor when the booking link already chose one. */
  asked: ReadonlySet<FollowUp>;
  language: ChatLanguage;
  /** Nothing left to ask: on to step 2 with M1's answer and everything the patient said. */
  onDone: (result: ParseIntentResponse, requestText: string) => void;
  /** Back to the request box, with everything said so far in it. */
  onEdit: (requestText: string) => void;
}

interface Turn {
  from: 'patient' | 'assistant';
  text: string;
}

/**
 * Step 1 as a short conversation, when the first message left out the day, the time or the doctor. The page asks (the
 * contract has no field for M1 to ask), the patient types, speaks or taps an answer, and M1 reads the whole request
 * again with the answer added. Each answer is checked like the first message; nothing is booked here.
 */
export const BookingChat: React.FC<BookingChatProps> = ({
  firstMessage,
  result,
  question,
  asked: alreadyAsked,
  language,
  onDone,
  onEdit,
}) => {
  const isAr = language === 'ar';
  const parseMutation = useParseIntent();
  const busy = parseMutation.isPending;
  const [requestText, setRequestText] = useState(firstMessage);
  const [latest, setLatest] = useState(result);
  const [open, setOpen] = useState<FollowUp>(question);
  const [asked, setAsked] = useState<ReadonlySet<FollowUp>>(() =>
    new Set(alreadyAsked).add(question)
  );
  const [turns, setTurns] = useState<Turn[]>(() => [
    { from: 'patient', text: firstMessage },
    { from: 'assistant', text: FOLLOW_UPS[question].question[language] },
  ]);
  const [answer, setAnswer] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const answerRef = useRef<HTMLInputElement>(null);
  const room = answerRoom(requestText, open, language);

  // Each new question puts the cursor in the answer box.
  useEffect(() => {
    if (turns[turns.length - 1]?.from === 'assistant') answerRef.current?.focus();
  }, [turns]);

  const ask = (next: FollowUp, again = false) => {
    const words = FOLLOW_UPS[next];
    setOpen(next);
    setAsked((current) => new Set(current).add(next));
    setTurns((current) => [
      ...current,
      { from: 'assistant', text: (again && words.again ? words.again : words.question)[language] },
    ]);
  };

  const carryOn = (understood: ParseIntentResponse, said: string) => {
    const next = nextFollowUp(understood, asked);
    if (next) ask(next);
    else onDone(understood, said);
  };

  const reply = async (text: string, choice?: QuickReply) => {
    const words = text.trim();
    if (!words || busy) return;
    const nextRequest = withAnswer(requestText, open, words, language);
    setErrorText(null);
    setAnswer('');
    setTurns((current) => [...current, { from: 'patient', text: words }]);

    if (choice?.keep && latest) {
      // "Any day / any time is fine": M1's last answer already says so.
      setRequestText(nextRequest);
      carryOn(latest, nextRequest);
      return;
    }
    try {
      const understood = await parseMutation.mutateAsync({
        patient_id: 'pat_001',
        text: nextRequest,
        language,
        today: clinicToday(),
      });
      setRequestText(nextRequest);
      setLatest(understood);
      carryOn(understood, nextRequest);
    } catch (error: unknown) {
      if (isNotUnderstood(error)) {
        // Still no day or time: ask again, without adding the unclear answer to the request.
        ask('when', true);
      } else {
        // Not sent (AI down, no connection): take the answer back so it can be sent again.
        setTurns((current) => current.slice(0, -1));
        setAnswer(words);
        setErrorText(getErrorMessage(error));
      }
    }
  };

  return (
    <div className="space-y-4">
      <div
        role="log"
        aria-label={isAr ? 'المحادثة' : 'Conversation'}
        className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"
      >
        <ol className="space-y-3">
          {turns.map((turn, index) => (
            <li
              key={index}
              className={cn(
                'flex items-end gap-2',
                turn.from === 'patient' ? 'justify-end' : 'justify-start'
              )}
            >
              {turn.from === 'assistant' && (
                <Bot
                  className="mb-1 h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400"
                  aria-hidden="true"
                />
              )}
              <p
                className={cn(
                  'max-w-[85%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 text-sm',
                  turn.from === 'patient'
                    ? 'bg-teal-600 text-white'
                    : 'bg-[var(--surface-subtle)] text-[var(--text-primary)]'
                )}
              >
                <span className="sr-only">
                  {turn.from === 'patient'
                    ? isAr
                      ? 'أنت: '
                      : 'You: '
                    : isAr
                      ? 'المساعد: '
                      : 'Assistant: '}
                </span>
                {turn.text}
              </p>
            </li>
          ))}
          {busy && (
            <li className="flex items-end gap-2">
              <Bot
                className="mb-1 h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400"
                aria-hidden="true"
              />
              <p className="rounded-2xl bg-[var(--surface-subtle)] px-3.5 py-2.5 text-sm italic text-[var(--text-secondary)]">
                {isAr ? 'جارٍ قراءة ردك…' : 'Reading your answer…'}
              </p>
            </li>
          )}
        </ol>
      </div>

      <div
        className="flex flex-wrap gap-2"
        role="group"
        aria-label={isAr ? 'ردود سريعة' : 'Quick answers'}
      >
        {FOLLOW_UPS[open].quickReplies.map((choice) => (
          <button
            key={choice.en}
            type="button"
            disabled={busy}
            onClick={() => void reply(choice[language], choice)}
            className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-primary)] transition hover:border-teal-500 hover:text-teal-700 focus-ring cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 dark:hover:text-teal-300"
          >
            {choice[language]}
          </button>
        ))}
      </div>

      <form
        className="space-y-2"
        onSubmit={(event) => {
          event.preventDefault();
          void reply(answer);
        }}
      >
        <Input
          ref={answerRef}
          label={isAr ? 'ردك' : 'Your answer'}
          value={answer}
          maxLength={room}
          autoComplete="off"
          disabled={busy}
          onChange={(event) => {
            setAnswer(event.target.value);
            if (errorText) setErrorText(null);
          }}
        />
        <div className="flex flex-wrap items-center justify-between gap-2">
          <VoiceInputButton
            language={language}
            disabled={busy}
            onText={(spoken) => setAnswer((current) => appendSpokenText(current, spoken, room))}
          />
          <Button
            type="submit"
            variant="primary"
            isLoading={busy}
            disabled={!answer.trim()}
            rightIcon={<Send className="h-4 w-4 rtl:-scale-x-100" />}
          >
            {isAr ? 'إرسال' : 'Send'}
          </Button>
        </div>
      </form>

      {errorText && (
        <div
          role="alert"
          className="flex items-center gap-2 rounded-xl border border-rose-500/20 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400"
        >
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => onEdit(requestText)}
        leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
      >
        {isAr ? 'تعديل الطلب' : 'Change my request'}
      </Button>
    </div>
  );
};
