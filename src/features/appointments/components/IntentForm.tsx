import React, { useState } from 'react';
import { Textarea } from '@/shared/ui/Textarea';
import { Button } from '@/shared/ui/Button';
import { VoiceInputButton } from '@/shared/ui/VoiceInputButton';
import { appendSpokenText } from '@/shared/utils/speech-to-text';
import { useParseIntent } from '../api/appointments.queries';
import { useDevStore } from '@/dev/dev-store';
import { getErrorMessage } from '@/core/api/error-messages';
import { Sparkles, ArrowRight, AlertCircle, Bot } from 'lucide-react';
import type { ParseIntentResponse } from '../models/appointment';

/** M1 accepts at most 300 characters (api-contract.md, M1 `text`). */
const MAX_REQUEST_CHARS = 300;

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
    try {
      const result = await parseMutation.mutateAsync({
        patient_id: 'pat_001',
        text: text.trim(),
        language,
        today: new Date().toISOString().split('T')[0]!,
      });

      onSuccess(result, text.trim());
    } catch (err: unknown) {
      setErrorText(getErrorMessage(err));
    }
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

      {/* Free text input, typed or spoken */}
      <div className="space-y-2">
        <Textarea
          label={isAr ? 'طلب حجز الموعد' : 'Your appointment request'}
          placeholder={isAr ? 'مثال: الأسبوع القادم صباحاً أو الخميس عصراً مع د. سارة' : 'e.g. Next week morning or Thursday afternoon with Dr. Sarah'}
          maxChars={MAX_REQUEST_CHARS}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (errorText) setErrorText(null);
          }}
          rows={4}
          helperText={
            isAr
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

      <div className="pt-2">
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

