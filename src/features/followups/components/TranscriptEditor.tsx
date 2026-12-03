import React from 'react';
import { useTranslation } from 'react-i18next';
import { Textarea } from '@/shared/ui/Textarea';
import { Bot, RotateCcw } from 'lucide-react';
import { Button } from '@/shared/ui/Button';

interface TranscriptEditorProps {
  transcript: string;
  onChange: (value: string) => void;
  onReset: () => void;
}

export const TranscriptEditor: React.FC<TranscriptEditorProps> = ({
  transcript,
  onChange,
  onReset,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  return (
    <div className="space-y-4 text-start">
      {/* Verification Banner */}
      <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3.5 space-y-1 text-xs">
        <div className="flex items-center justify-between text-teal-800 dark:text-teal-300 font-bold">
          <span className="flex items-center gap-1.5">
            <Bot className="h-4 w-4" />
            <span>{isAr ? 'صوتك كنص' : 'Your voice as text'}</span>
          </span>
          <span className="rounded-full bg-teal-500/20 px-2 py-0.5 text-[10px] font-mono">
            {isAr ? 'يرجى المراجعة' : 'Please check it'}
          </span>
        </div>
        <p className="text-[11px] text-teal-900 dark:text-teal-200">
          {isAr
            ? 'راجع النص أدناه. يمكنك تصحيح أي كلمة لم تُفهم جيدًا قبل إرسال إجابتك إلى الطبيب.'
            : 'Please review the text below. You can correct any misheard words before submitting your answer to the doctor.'}
        </p>
      </div>

      <Textarea
        label={isAr ? 'إجابتك المكتوبة' : 'Your Transcribed Answer'}
        value={transcript}
        onChange={(e) => onChange(e.target.value)}
        rows={4}
        helperText={
          isAr
            ? 'عدّل كما تريد. النص بعد التعديل هو ما سيصل إلى طبيبك.'
            : 'Edit freely. The updated text is what your doctor will receive.'
        }
      />

      <div className="flex justify-end">
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={onReset}
          leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
        >
          {isAr ? 'إعادة التسجيل' : 'Re-record Voice'}
        </Button>
      </div>
    </div>
  );
};
