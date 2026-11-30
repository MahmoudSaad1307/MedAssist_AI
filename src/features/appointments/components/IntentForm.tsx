import React, { useState } from 'react';
import { Textarea } from '@/shared/ui/Textarea';
import { Button } from '@/shared/ui/Button';
import { useParseIntent } from '../api/appointments.queries';
import { useDevStore } from '@/dev/dev-store';
import { getErrorMessage } from '@/core/api/error-messages';
import { Sparkles, ArrowRight, AlertCircle, Bot, MessageCircleQuestion } from 'lucide-react';
import type { ParseIntentResponse, MissingInfo } from '../models/appointment';

const MAX_CHARS = 300;

/** Quick answers for each missing detail. `sends` is worded so the AI cannot misread it. */
const QUICK_ANSWERS: Record<MissingInfo, { en: string; ar: string; sendsEn: string; sendsAr: string }[]> = {
  time_of_day: [
    { en: 'Morning', ar: 'الصبح', sendsEn: 'in the morning', sendsAr: 'الصبح' },
    { en: 'Afternoon', ar: 'بعد الظهر', sendsEn: 'in the afternoon', sendsAr: 'بعد الظهر' },
    { en: 'Evening', ar: 'مساءً', sendsEn: 'in the evening', sendsAr: 'مساءً' },
    { en: 'Any time', ar: 'أي وقت', sendsEn: 'any time is fine', sendsAr: 'أي وقت يناسبني' },
  ],
  doctor: [{ en: 'Any doctor', ar: 'أي طبيب', sendsEn: 'any available doctor is fine', sendsAr: 'أي طبيب متاح يناسبني' }],
};

interface PendingFollowUp {
  result: ParseIntentResponse; // what M1 understood so far, used if the patient skips the question
  askedFor: string; // the request text the question is about
  notUnderstood: boolean; // the last answer told us nothing new, so the same question is asked again
}

/** True when the answer filled in nothing: the same details are still missing. */
const nothingNew = (before: MissingInfo[], after: MissingInfo[]) =>
  after.length >= before.length && after.every((info) => before.includes(info));

/** "I want to book tomorrow." + "potato" -> "I want to book tomorrow. potato" (no doubled full stop). */
const withAnswer = (request: string, answer: string) => `${request.replace(/[.。\s]+$/u, '')}. ${answer.trim()}`;

interface IntentFormProps {
  onSuccess: (result: ParseIntentResponse, rawText: string) => void;
  initialText?: string;
}

export const IntentForm: React.FC<IntentFormProps> = ({ onSuccess, initialText = '' }) => {
  const [text, setText] = useState(initialText);
  const [errorText, setErrorText] = useState<string | null>(null);
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const parseMutation = useParseIntent();
  const [pending, setPending] = useState<PendingFollowUp | null>(null);
  const [answer, setAnswer] = useState('');

  const quickPresets = isAr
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
      setErrorText(isAr ? 'يرجى كتابة الوقت أو الطبيب المفضل لزيارتك.' : 'Please tell us when you would like to book your visit.');
      return;
    }

    setErrorText(null);
    await understand(text.trim(), null);
  };

  /**
   * Sends the request to M1. If something is missing, ask the patient; otherwise go on to step 2.
   * `question` is the open question when `requestText` is the request plus the patient's answer to it.
   */
  const understand = async (requestText: string, question: PendingFollowUp | null) => {
    try {
      const result = await parseMutation.mutateAsync({
        patient_id: 'pat_001',
        text: requestText,
        language,
        today: new Date().toISOString().split('T')[0]!,
      });

      // An answer like "potato" fills in nothing: ask the same question again, and forget that answer.
      const before = question?.result.follow_up?.missing;
      if (before && result.follow_up && nothingNew(before, result.follow_up.missing)) {
        setPending({ ...question!, notUnderstood: true });
        setAnswer('');
        return;
      }

      setText(requestText);
      setAnswer('');
      if (result.follow_up) {
        setPending({ result, askedFor: requestText, notUnderstood: false });
        return;
      }
      setPending(null);
      onSuccess(result, requestText);
    } catch (err: unknown) {
      setErrorText(getErrorMessage(err));
    }
  };

  /** The patient's answer is added to their request, and the whole request is understood again. */
  const sendAnswer = async () => {
    if (!pending || !answer.trim()) return;
    setErrorText(null);
    await understand(withAnswer(pending.askedFor, answer).slice(0, MAX_CHARS), pending);
  };

  const skipQuestion = () => {
    if (!pending) return;
    onSuccess(pending.result, pending.askedFor);
  };

  // Room left for the answer, so the request plus the answer stays within the 300 characters M1 accepts.
  const answerRoom = Math.max(0, MAX_CHARS - (pending?.askedFor.length ?? 0) - 2);

  const addQuickAnswer = (phrase: string) => {
    setAnswer((current) => (current.trim() ? `${current.trim()}${isAr ? '، ' : ', '}${phrase}` : phrase).slice(0, answerRoom));
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-start max-w-xl mx-auto">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          {isAr ? 'الخطوة ١: أخبرنا بالموعد المناسب لك' : 'Step 1: Tell Us When You Want to Visit'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'اكتب طلبك بكلماتك العادية، وسيقوم النظام باقتراح المواعيد والأطباء المناسبين.'
            : 'Write in your own words. Our clinical intent parser will identify your preferred dates and doctors.'}
        </p>
      </div>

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

      {/* Free text input */}
      <Textarea
        label={isAr ? 'طلب حجز الموعد' : 'Your appointment request'}
        placeholder={isAr ? 'مثال: الأسبوع القادم صباحاً أو الخميس عصراً مع د. سارة' : 'e.g. Next week morning or Thursday afternoon with Dr. Sarah'}
        maxChars={300}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setPending(null); // a new request starts over
          if (errorText) setErrorText(null);
        }}
        rows={4}
        helperText={
          isAr
            ? 'الحد الأقصى ٣٠٠ حرف. لن يتم تأكيد الحجز تلقائياً؛ ستختار الموعد بنفسك في الخطوة التالية.'
            : 'Max 300 characters. The AI never books by itself; you will review and pick an exact slot.'
        }
      />

      {/* Follow-up question: the service asks for what the request left out */}
      {pending?.result.follow_up && (
        <div className="space-y-3 rounded-xl border border-teal-500/30 bg-teal-500/5 p-4" role="status" aria-live="polite">
          <div className="flex items-start gap-2.5">
            <MessageCircleQuestion className="h-5 w-5 shrink-0 text-teal-600 dark:text-teal-400" />
            <div className="space-y-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">{pending.result.follow_up.question}</p>
              <p className="text-[11px] text-[var(--text-muted)]">
                {isAr ? `فهمنا حتى الآن: ${pending.result.summary_text}` : `So far we understood: ${pending.result.summary_text}`}
              </p>
            </div>
          </div>

          {pending.notUnderstood && (
            <div className="flex items-center gap-2 rounded-lg bg-amber-500/10 p-2.5 text-xs text-amber-800 dark:text-amber-300 border border-amber-500/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>
                {isAr
                  ? 'عذرًا، لم أفهم إجابتك. اختر أحد الخيارات، أو اكتبها بطريقة أخرى، أو تخطَّ السؤال.'
                  : "Sorry, I didn't understand your answer. Pick one of the options, say it another way, or skip the question."}
              </span>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {pending.result.follow_up.missing.flatMap((info) => QUICK_ANSWERS[info] ?? []).map((quick) => (
              <button
                key={quick.en}
                type="button"
                onClick={() => addQuickAnswer(isAr ? quick.sendsAr : quick.sendsEn)}
                className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 focus-ring transition cursor-pointer"
              >
                {isAr ? quick.ar : quick.en}
              </button>
            ))}
          </div>

          <Textarea
            label={isAr ? 'إجابتك' : 'Your answer'}
            placeholder={isAr ? 'مثال: الصبح مع د. سارة' : 'e.g. In the morning with Dr. Sarah'}
            maxChars={answerRoom}
            value={answer}
            onChange={(e) => {
              setAnswer(e.target.value.slice(0, answerRoom));
              if (pending.notUnderstood) setPending({ ...pending, notUnderstood: false });
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendAnswer();
              }
            }}
            rows={2}
          />

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="primary"
              size="sm"
              disabled={!answer.trim()}
              isLoading={parseMutation.isPending}
              onClick={() => void sendAnswer()}
            >
              {isAr ? 'إرسال الإجابة' : 'Send answer'}
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={skipQuestion} disabled={parseMutation.isPending}>
              {isAr ? 'تخطي والمتابعة' : 'Skip and continue'}
            </Button>
          </div>
        </div>
      )}

      {errorText && (
        <div className="flex items-center gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400 border border-rose-500/20" role="alert">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{errorText}</span>
        </div>
      )}

      {/* AI Notice Badge */}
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

      <div className="pt-2" hidden={Boolean(pending)}>
        <Button
          type="submit"
          variant="primary"
          className="w-full sm:w-auto"
          isLoading={parseMutation.isPending}
          rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
        >
          {isAr ? 'تحليل الطلب والمتابعة' : 'Continue'}
        </Button>
      </div>
    </form>
  );
};

