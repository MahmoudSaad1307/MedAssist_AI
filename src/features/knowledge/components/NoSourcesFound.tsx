import React from 'react';
import { ShieldAlert, BookX } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';

interface NoSourcesFoundProps {
  query: string;
  message?: string | null;
}

export const NoSourcesFound: React.FC<NoSourcesFoundProps> = ({
  query,
  message,
}) => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const title =
    message ||
    (isAr ? 'لم يتم العثور على مصدر موثوق لهذا السؤال' : 'No reliable source found for this question');

  return (
    <div className="rounded-2xl border border-amber-500/30 bg-amber-500/5 p-8 text-center space-y-4 max-w-xl mx-auto text-start">
      <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-400">
        <BookX className="h-7 w-7" />
      </div>

      <div className="space-y-1.5 text-center">
        <h3 className="text-base font-bold text-[var(--text-primary)]">{title}</h3>
        <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
          {isAr
            ? 'لا تحتوي قاعدة المعرفة على مراجع سريرية موثقة بدرجة تطابق كافية للإجابة عن:'
            : 'The knowledge base does not contain verified clinical literature with sufficient similarity to answer:'}
          <span className="block font-semibold text-[var(--text-primary)] mt-1 italic">
            &ldquo;{query}&rdquo;
          </span>
        </p>
      </div>

      {/* Safety Policy Notice */}
      <div className="flex items-start gap-2.5 rounded-xl bg-[var(--surface-card)] p-3.5 border border-amber-500/20 text-xs text-[var(--text-secondary)]">
        <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
        <div className="space-y-0.5">
          <span className="font-bold text-[var(--text-primary)]">
            {isAr ? 'بروتوكول السلامة السريرية: الامتناع بدلاً من التخمين' : 'Clinical Safety Protocol: Decline Instead of Guessing'}
          </span>
          <p className="text-[11px] leading-relaxed">
            {isAr
              ? 'يمتنع النظام تماماً عن ارتجال أي إجابات أو شروحات طبية غير مستندة إلى إرشادات منشورة ومعتمدة في قاعدة المعرفة.'
              : 'MedAssist AI strictly refuses to improvise answers or hallucinate medical explanations without grounded, published guidelines.'}
          </p>
        </div>
      </div>
    </div>
  );
};
