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
  MAX_ANSWER_CHARS,
  answered,
  beforeVisitText,
  fromToday,
  inThePast,
  pastText,
  chatRequest,
  doctorQuickReplies,
  earliestAnswer,
  isNotUnderstood,
  mentionsNoPreference,
  newlyUnderstood,
  nextFollowUp,
  onlyNoPreference,
  saidAnyFor,
  unclearText,
  understoodText,
  type ChatAnswer,
  type ChatLanguage,
  type FollowUp,
  type QuickReply,
} from '../models/booking-chat';
import { useBookingDoctors } from '../models/doctor-directory';
import { clinicToday } from '../models/clinic-dates';
import { fromVisitOn } from '../models/reschedule';
import type { Appointment, ParseIntentResponse } from '../models/appointment';
import { useCurrentPatientId } from '@/core/auth/current-patient';

interface BookingChatProps {
  /** What the patient wrote first. */
  firstMessage: string;
  /**
   * What M1 reads of the first message: all of it, or nothing when its day was before the visit being moved (the
   * time it asked for is then one of `answers`). Otherwise M1 might keep reading that day after the patient gives
   * another.
   */
  firstRequest?: string;
  /** Rescheduling: the visit being moved. A day before it is refused at once, never taken and confirmed. */
  visit?: Pick<Appointment, 'start'>;
  /** What M1 made of it, or null when it found no day and no time. */
  result: ParseIntentResponse | null;
  /** The first thing to ask. */
  question: FollowUp;
  /** Not to be asked: what the first message said "any" to, and the doctor when the booking link chose one. */
  settled: ReadonlySet<FollowUp>;
  /** Answers M1 already read with the first message ("as soon as possible", when it had no preference). */
  answers?: ChatAnswer[];
  /** Said before the first question, instead of what M1 understood. */
  opening?: string;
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

const sentences = (...parts: string[]) => parts.filter(Boolean).join(' ');

/**
 * Step 1 as a short conversation, when the first message left out the day, the time or the doctor. The page asks (the
 * contract has no field for M1 to ask), the patient types, speaks or taps an answer, and M1 reads the whole request
 * again with the answer added. Every answer is handled the same way, whatever the question:
 *   - it says what was missing: say back what was understood, then ask the next question;
 *   - it says the patient has no preference ("not sure", "any time"): take that as anything, and go on;
 *   - it has nothing for the question ("potato"): say so, and ask the same question again.
 * Nothing is booked here.
 */
export const BookingChat: React.FC<BookingChatProps> = ({
  firstMessage,
  firstRequest = firstMessage,
  visit,
  result,
  question,
  settled: settledBefore,
  answers: answersBefore = [],
  opening,
  language,
  onDone,
  onEdit,
}) => {
  const isAr = language === 'ar';
  const parseMutation = useParseIntent();
  const busy = parseMutation.isPending;
  const answerRef = useRef<HTMLInputElement>(null);
  const patientId = useCurrentPatientId();
  const { data: bookingDoctors = [] } = useBookingDoctors();
  // The answers M1 read, in order. An answer with nothing in it isn't kept, so it can't crowd out the next one.
  const [answers, setAnswers] = useState<ChatAnswer[]>(answersBefore);
  const [latest, setLatest] = useState(result);
  const [open, setOpen] = useState<FollowUp>(question);
  const [settled, setSettled] = useState<ReadonlySet<FollowUp>>(settledBefore);
  // Answers in a row with nothing in them for the open question, to vary how it is asked again.
  const [misses, setMisses] = useState(0);
  const [turns, setTurns] = useState<Turn[]>(() => [
    { from: 'patient', text: firstMessage },
    {
      from: 'assistant',
      text: sentences(
        opening ?? (result ? understoodText(newlyUnderstood(null, result, language, bookingDoctors), language) : ''),
        FOLLOW_UPS[question].question[language]
      ),
    },
  ]);
  const [answer, setAnswer] = useState('');
  const [errorText, setErrorText] = useState<string | null>(null);

  // Each new question puts the cursor in the answer box.
  useEffect(() => {
    if (turns[turns.length - 1]?.from === 'assistant') answerRef.current?.focus();
  }, [turns]);

  const say = (text: string) => setTurns((current) => [...current, { from: 'assistant', text }]);

  const read = (sent: ChatAnswer[]) =>
    parseMutation.mutateAsync({
      patient_id: patientId,
      text: chatRequest(firstRequest, sent, language),
      language,
      today: clinicToday(),
    });

  const reply = async (text: string, choice?: QuickReply) => {
    const words = text.trim();
    if (!words || busy) return;
    const asked = open;
    setErrorText(null);
    setAnswer('');
    setTurns((current) => [...current, { from: 'patient', text: words }]);

    // Settled now: the questions given, and any the answer said "any" to ("evening, any doctor").
    const settle = (...questions: FollowUp[]) =>
      new Set<FollowUp>([...settled, ...questions, ...saidAnyFor(words)]);

    // Say `lead`, then ask what is still missing, or go on to step 2 when nothing is.
    const goOn = (
      understood: ParseIntentResponse,
      sent: ChatAnswer[],
      nowSettled: ReadonlySet<FollowUp>,
      lead: string
    ) => {
      setAnswers(sent);
      setLatest(understood);
      setSettled(nowSettled);
      setMisses(0);
      const next = nextFollowUp(understood, nowSettled);
      if (!next) {
        onDone(understood, chatRequest(firstRequest, sent, language));
        return;
      }
      setOpen(next);
      say(sentences(lead, FOLLOW_UPS[next].question[language]));
    };

    // No preference for the open question: keep what M1 understood. Before M1 understood anything, that means
    // the earliest free times, any day and any time.
    const noPreference = async () => {
      if (latest) {
        goOn(latest, answers, settle(asked), FOLLOW_UPS[asked].noPreference[language]);
        return;
      }
      const sent = [...answers, earliestAnswer(language)];
      goOn(await read(sent), sent, settle('when', 'day', 'time'), FOLLOW_UPS.when.noPreference[language]);
    };

    try {
      if (choice?.keep || (!choice && onlyNoPreference(words))) {
        await noPreference();
        return;
      }
      const sent = [...answers, { question: asked, text: words }];
      let understood = await read(sent).catch((error: unknown) => {
        if (isNotUnderstood(error)) return null; // no day and no time in the whole request yet
        throw error;
      });
      const today = clinicToday();
      if (inThePast(understood, words, today)) {
        // A day that has passed: say so and ask for another day. The answer isn't kept, so M1 never reads it again.
        setOpen('day');
        setMisses(0);
        say(sentences(pastText(understood, today, language), FOLLOW_UPS.day.question[language]));
        return;
      }
      if (understood && !visit) understood = fromToday(understood, today);
      if (understood && visit) {
        const later = fromVisitOn(understood, visit, today);
        if (later === 'before') {
          // Rescheduling to a day before the visit: say so and ask for another day. The answer isn't kept, so M1
          // never reads that day again.
          setOpen('day');
          setMisses(0);
          say(sentences(beforeVisitText(understood, visit.start, language), FOLLOW_UPS.day.question[language]));
          return;
        }
        understood = later;
      }
      const gained = understood ? newlyUnderstood(latest, understood, language, bookingDoctors) : [];
      if (understood && (answered(asked, understood) || gained.length > 0)) {
        // It answered the question, or told M1 something else new ("tomorrow" to the time question): say what was
        // understood, and ask the question again only if it is still open.
        const nowSettled = answered(asked, understood) ? settle(asked) : settle();
        goOn(understood, sent, nowSettled, understoodText(gained, language, turns.length / 2));
        return;
      }
      if (mentionsNoPreference(words)) {
        await noPreference();
        return;
      }
      // Nothing in it for the question: say so and ask again. It isn't added to the request M1 reads.
      say(unclearText(asked, misses, words, language));
      setMisses((count) => count + 1);
    } catch (error: unknown) {
      // Not sent (AI down, no connection): take the answer back so it can be sent again.
      setTurns((current) => current.slice(0, -1));
      setAnswer(words);
      setErrorText(getErrorMessage(error));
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
                  'min-w-0 max-w-[85%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2.5 text-sm',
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
        {(open === 'doctor' ? doctorQuickReplies(bookingDoctors) : FOLLOW_UPS[open].quickReplies).map((choice) => (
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
          maxLength={MAX_ANSWER_CHARS}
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
            onText={(spoken) =>
              setAnswer((current) => appendSpokenText(current, spoken, MAX_ANSWER_CHARS))
            }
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
        onClick={() => onEdit(chatRequest(firstMessage, answers, language))}
        leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
      >
        {isAr ? 'تعديل الطلب' : 'Change my request'}
      </Button>
    </div>
  );
};
