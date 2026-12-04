import React, { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Sparkles, CheckCircle2, ArrowRight } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/core/auth/auth.store';
import { useDevStore } from '@/dev/dev-store';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import GenerateForm from '../components/GenerateForm';
import type { GeneratedContentItem } from '../models/education';

const GenerateContentPage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const { role: devRole } = useDevStore();
  const role = user?.role ?? devRole;
  const [generatedItems, setGeneratedItems] = useState<GeneratedContentItem[] | null>(null);

  // Guard: only doctor/admin
  if (role === 'patient') {
    return <Navigate to="/education" replace />;
  }

  const reviewerId = user?.doctor_id || user?.user_id || (role === 'doctor' ? 'doc_003' : 'admin_001');

  const handleSuccess = (items: GeneratedContentItem[]) => {
    setGeneratedItems(items);
  };

  return (
    <div className="mx-auto max-w-xl space-y-6">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
        <div className="border-b border-[var(--border-default)] pb-4">
          <h1 className="flex items-center gap-2 text-xl font-bold text-[var(--text-primary)]">
            <Sparkles className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            {isAr ? 'توليد محتوى تثقيفي طبي' : 'Generate Educational Content'}
          </h1>
          <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'إنشاء مواد تثقيفية بلغة مبسطة للمرضى مستندة إلى مصادر قاعدة المعرفة المعتمدة. تتم صياغة المحتوى بالذكاء الاصطناعي ويخضع لمراجعة واعتماد الطبيب قبل النشر.'
              : 'Create plain-language patient education from verified knowledge base sources. Content is drafted by AI and must be reviewed by a doctor before publication.'}
          </p>
        </div>
      </ScrollAnimation>

      {/* Success state */}
      {generatedItems ? (
        <ScrollAnimation variant="fade-up" delay={150}>
          <div className="space-y-4" role="status" aria-live="polite">
            <div className="flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-800/40 dark:bg-emerald-900/20">
              <CheckCircle2 className="h-6 w-6 flex-shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              <div>
                <p className="text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'بدأ توليد المحتوى بنجاح!' : 'Content generation started!'}
                </p>
                <p className="text-xs text-emerald-600 dark:text-emerald-400">
                  {isAr
                    ? `تم إنشاء ${generatedItems.length} عنصر كمسودة قيد الانتظار — في انتظار مراجعة واعتماد الطبيب.`
                    : `${generatedItems.length} item${generatedItems.length !== 1 ? 's' : ''} created as pending — awaiting doctor review.`}
                </p>
              </div>
            </div>

            <ul className="space-y-2" aria-label="Generated content items">
              {generatedItems.map((item) => (
                <li
                  key={item.content_id}
                  className="flex items-center justify-between gap-3 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-3"
                >
                  <div className="text-sm">
                    <span className="font-medium text-[var(--text-primary)] uppercase">{item.language}</span>
                    <span className="ms-2 text-xs text-[var(--text-secondary)]">{item.content_id}</span>
                  </div>
                  <span className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-700 dark:bg-amber-900/30 dark:text-amber-300">
                    {item.review_status}
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/education/review"
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-500 focus-ring min-h-[44px]"
              >
                <ArrowRight className="h-4 w-4 rtl:rotate-180" aria-hidden="true" />
                {isAr ? 'الانتقال إلى قائمة المراجعة' : 'Go to Review Queue'}
              </Link>
              <button
                type="button"
                onClick={() => setGeneratedItems(null)}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
              >
                {isAr ? 'توليد المزيد' : 'Generate More'}
              </button>
            </div>
          </div>
        </ScrollAnimation>
      ) : (
        <ScrollAnimation variant="fade-up" delay={150}>
          <GenerateForm requestedBy={reviewerId} onSuccess={handleSuccess} />
        </ScrollAnimation>
      )}
    </div>
  );
};

export default GenerateContentPage;
