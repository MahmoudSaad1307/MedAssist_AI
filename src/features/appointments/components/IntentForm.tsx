import React, { useState } from 'react';
import { Textarea } from '@/shared/ui/Textarea';
import { Button } from '@/shared/ui/Button';
import { VoiceInputButton } from '@/shared/ui/VoiceInputButton';
import { appendSpokenText } from '@/shared/utils/speech-to-text';
import { useParseIntent } from '../api/appointments.queries';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { Sparkles, ArrowRight, AlertCircle, Bot } from 'lucide-react';
import { BookingChat } from './BookingChat';
import {
  FOLLOW_UPS,
  MAX_REQUEST_CHARS,
  beforeVisitText,
  fromToday,
  inThePast,
  pastText,
  chatRequest,
  earliestAnswer,
  isNotUnderstood,
  mentionsNoPreference,
  nextFollowUp,
  saidAnyFor,
  timeAnswer,
  type ChatAnswer,
  type FollowUp,
} from '../models/booking-chat';
import { useBookingDoctors } from '../models/doctor-directory';
import { clinicToday } from '../models/clinic-dates';
import { fromVisitOn } from '../models/reschedule';
import type { Appointment, ParseIntentResponse } from '../models/appointment';
import { useCurrentPatientId } from '@/core/auth/current-patient';

interface IntentFormProps {
  onSuccess: (result: ParseIntentResponse, rawText: string) => void;
  initialText?: string;
  /** The booking link already chose the doctor (?doctor=), so step 1 doesn't ask for one. */
  doctorChosen?: boolean;
  /** "book": step 1 of booking. "reschedule": the same box and conversation, to say when to move a visit to. */
  variant?: 'book' | 'reschedule';
  /** Rescheduling: the visit being moved. A day before it is refused in the conversation, never confirmed. */
  visit?: Pick<Appointment, 'start'>;
}

/** The first message left something out, so step 1 goes on as a conversation (BookingChat). */
interface OpenChat {
  firstMessage: string;
  /** What M1 reads of it: '' when its day was before the visit being moved. */
  firstRequest?: string;
  /** What M1 made of the first message, or null when it found no day and no time. */
  result: ParseIntentResponse | null;
  question: FollowUp;
  settled: ReadonlySet<FollowUp>;
  answers: ChatAnswer[];
  opening?: string;
}

export const IntentForm: React.FC<IntentFormProps> = ({
  onSuccess,
  initialText = '',
  doctorChosen = false,
  variant = 'book',
  visit,
}) => {
  const [text, setText] = useState(initialText);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [chat, setChat] = useState<OpenChat | null>(null);
  const { language } = usePreferencesStore();
  const patientId = useCurrentPatientId();
  const isAr = language === 'ar';
  const moving = variant === 'reschedule';
  const parseMutation = useParseIntent();
  useBookingDoctors();

  const quickPresets = moving
    ? isAr
      ? ['غدًا مساءً', 'الأسبوع القادم صباحًا', 'في أقرب وقت']
      : ['Tomorrow evening', 'Next week in the morning', 'As soon as possible']
    : isAr
      ? [
          'الأسبوع القادم صباحاً مع طبيب الباطنة',
          'غداً بعد الظهر مع د. طارق منصور',
          'الإثنين القادم صباحاً للفحص الدوري',
        ]
      : [
          'Next week in the morning',
          'Tomorrow afternoon with Dr. Tarek',
          'Next Monday morning for a check-up',
        ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!text.trim()) {
      setErrorText(
        moving
          ? isAr
            ? 'يرجى كتابة الوقت الجديد الذي تريده.'
            : 'Please tell us when you would like to move your visit to.'
          : isAr
            ? 'يرجى كتابة الوقت أو الطبيب المفضل لزيارتك.'
            : 'Please tell us when you would like to book your visit.'
      );
      return;
    }

    setErrorText(null);
    const request = text.trim();
    // Not to be asked: the doctor the booking link chose, and whatever the message said "any" to ("any time").
    const settled = new Set<FollowUp>([...(doctorChosen ? ['doctor' as const] : []), ...saidAnyFor(request)]);
    const read = (answers: ChatAnswer[]) =>
      parseMutation.mutateAsync({
        patient_id: patientId,
        text: answers.length > 0 ? chatRequest(request, answers, language) : request,
        language,
        today: clinicToday(),
      });
    try {
      let answers: ChatAnswer[] = [];
      let opening: string | undefined;
      let result = await read(answers).catch((error: unknown) => {
        if (isNotUnderstood(error)) return null; // no day and no time: the conversation asks when
        throw error;
      });
      if (!result && mentionsNoPreference(request)) {
        // No day or time, and no preference ("whenever", "not sure when"): the earliest free times.
        answers = [earliestAnswer(language)];
        result = await read(answers);
        settled.add('when').add('day').add('time');
        opening = FOLLOW_UPS.when.noPreference[language];
      }

      const today = clinicToday();
      if (inThePast(result, request, today)) {
        // A day that has passed ("yesterday", "last week", 10 December on the 11th): say so and ask for another day.
        // M1 won't read the message again; the time it asked for is kept as an answer.
        const time = result ? timeAnswer(result, language) : null;
        setChat({
          firstMessage: request,
          firstRequest: '',
          result: null,
          question: 'day',
          settled,
          answers: time ? [time] : [],
          opening: pastText(result, today, language),
        });
        return;
      }
      if (result && !visit) result = fromToday(result, today);

      if (result && visit) {
        const later = fromVisitOn(result, visit, today);
        if (later === 'before') {
          // Its day is before the visit being moved: say so and ask for another day. M1 won't read the message
          // again, or it might keep that day; the time it asked for is kept as an answer.
          const time = timeAnswer(result, language);
          setChat({
            firstMessage: request,
            firstRequest: '',
            result: null,
            question: 'day',
            settled,
            answers: time ? [time] : [],
            opening: beforeVisitText(result, visit.start, language),
          });
          return;
        }
        result = later;
      }

      // A missing day, time or doctor is asked for before step 2; a complete request goes straight on.
      const question = nextFollowUp(result, settled);
      if (question) setChat({ firstMessage: request, result, question, settled, answers, opening });
      else if (result) onSuccess(result, chatRequest(request, answers, language));
    } catch (err: unknown) {
      setErrorText(getErrorMessage(err));
    }
  };

  const header = (
    <div className="space-y-1">
      <h2 className="text-lg font-bold text-[var(--text-primary)]">
        {moving
          ? isAr
            ? 'إلى متى تحب أن تنقل موعدك؟'
            : 'When would you like to move it to?'
          : isAr
            ? 'الخطوة ١: أخبرنا بالموعد المناسب لك'
            : 'Step 1: Tell Us When You Want to Visit'}
      </h2>
      <p className="text-xs text-[var(--text-secondary)]">
        {moving
          ? isAr
            ? 'اكتب أو قل اليوم والوقت بكلماتك، مثل "الأحد القادم مساءً". نعرض فقط المواعيد المتاحة بعد موعدك الحالي.'
            : 'Type or say the day and time in your own words, like "next Sunday evening". Only free times after your current visit are offered.'
          : isAr
            ? 'اكتب طلبك بكلماتك، وسيجد لك المساعد الأيام والأوقات والأطباء المناسبين.'
            : 'Write in your own words, and the assistant will find the days, times and doctors that suit you.'}
      </p>
    </div>
  );

  if (chat) {
    return (
      <div className="space-y-6 text-start max-w-xl mx-auto">
        {header}
        <BookingChat
          {...chat}
          visit={visit}
          language={language}
          onDone={onSuccess}
          onEdit={(requestText) => {
            setText(requestText);
            setChat(null);
          }}
        />
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-start max-w-xl mx-auto">
      {header}

      {/* Quick suggestions */}
      <div className="space-y-2">
        <span className="text-xs font-semibold text-[var(--text-muted)] flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
          <span>{isAr ? 'جرب أحد الاقتراحات السريعة:' : 'Try quick suggestions:'}</span>
        </span>
        <div className="flex flex-wrap gap-2">
          {quickPresets.map((preset) => (
            <button
              key={preset}
              type="button"
              onClick={() => {
                setText(preset);
                setErrorText(null);
              }}
              className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 focus-ring transition cursor-pointer"
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      {/* Free text input, typed or spoken */}
      <div className="space-y-2">
        <Textarea
          label={
            moving
              ? isAr
                ? 'الموعد الجديد'
                : 'Your new time'
              : isAr
                ? 'طلب حجز الموعد'
                : 'Your appointment request'
          }
          placeholder={
            moving
              ? isAr
                ? 'مثال: الأحد القادم مساءً أو الخميس الساعة 10 صباحًا'
                : 'e.g. Next Sunday evening, or Thursday at 10 am'
              : isAr
                ? 'مثال: الأسبوع القادم صباحاً أو الخميس عصراً مع د. سارة'
                : 'e.g. Next week morning or Thursday afternoon with Dr. Sarah'
          }
          maxChars={MAX_REQUEST_CHARS}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (errorText) setErrorText(null);
          }}
          rows={4}
          helperText={
            moving
              ? isAr
                ? 'الحد الأقصى ٣٠٠ حرف. لن يتغير موعدك حتى تختار الوقت الجديد وتؤكده.'
                : 'Max 300 characters. Your visit only moves once you pick a new time and confirm it.'
              : isAr
                ? 'الحد الأقصى ٣٠٠ حرف. لن يتم تأكيد الحجز تلقائياً؛ ستختار الموعد بنفسك في الخطوة التالية.'
                : 'Max 300 characters. The AI never books by itself; you will review and pick an exact slot.'
          }
        />
        <VoiceInputButton
          language={language}
          disabled={parseMutation.isPending}
          onText={(spoken) => {
            setText((current) => appendSpokenText(current, spoken, MAX_REQUEST_CHARS));
            setErrorText(null);
          }}
        />
      </div>

      {errorText && (
        <div className="flex items-center gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400 border border-rose-500/20" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      {/* AI Notice Badge (the reschedule dialog says it in its helper text instead) */}
      {!moving && (
        <div className="flex items-start gap-2.5 rounded-xl bg-teal-500/10 p-3.5 border border-teal-500/20 text-xs text-teal-900 dark:text-teal-200">
          <Bot className="h-4 w-4 shrink-0 mt-0.5 text-teal-600 dark:text-teal-400" />
          <div className="space-y-0.5">
            <span className="font-semibold">{isAr ? 'قاعدة التحقق والأمان' : 'AI Safety & Verification Rule'}</span>
            <p className="text-[11px] text-teal-800 dark:text-teal-300">
              {isAr
                ? 'يقوم المساعد الذكي بتحويل طلبك إلى نطاق مواعيد مقترح فقط، وتراجع الموعد وتختاره بنفسك في الخطوة التالية.'
                : 'The AI only translates your sentence into a date range. You will verify what was understood in the next step.'}
            </p>
          </div>
        </div>
      )}

      <div className="pt-2">
        <Button
          type="submit"
          variant="primary"
          className="w-full sm:w-auto"
          isLoading={parseMutation.isPending}
          rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
        >
          {moving
            ? isAr
              ? 'ابحث عن مواعيد متاحة'
              : 'Find free times'
            : isAr
              ? 'تحليل الطلب والمتابعة'
              : 'Continue'}
        </Button>
      </div>
    </form>
  );
};

