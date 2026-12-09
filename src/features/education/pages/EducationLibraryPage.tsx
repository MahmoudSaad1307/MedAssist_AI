import React, { useId } from 'react';
import { BookOpen, Filter } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { useEducationList } from '../api/education.queries';
import EducationCard from '../components/EducationCard';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import type { ListContentRequest, ContentLanguage } from '../models/education';
import type { Audience } from '../models/education';

const TOPIC_LABELS: Record<string, { ar: string; en: string }> = {
  hba1c: { ar: 'السكر التراكمي HbA1c', en: 'HbA1c' },
  diabetes: { ar: 'السكري', en: 'Diabetes' },
  hypertension: { ar: 'ارتفاع ضغط الدم', en: 'Hypertension' },
  glucose: { ar: 'نسبة الجلوكوز', en: 'Glucose' },
  cholesterol: { ar: 'الكوليسترول', en: 'Cholesterol' },
};

const TOPICS = Object.keys(TOPIC_LABELS);

const EducationLibraryPage: React.FC = () => {
  const { user } = useAuthStore();
  const appLang = usePreferencesStore((state) => state.language);
  const role = user?.role ?? 'patient';
  const navigate = useNavigate();

  // Filters (local UI state)
  const [topicFilter, setTopicFilter] = React.useState<string>('');
  const [langFilter, setLangFilter] = React.useState<ContentLanguage | ''>('');

  const audience: Audience = role === 'patient' ? 'patient' : 'doctor';

  const req: ListContentRequest = {
    audience,
    topic: topicFilter || null,
    language: (langFilter as ContentLanguage) || null,
  };

  const query = useEducationList(req);
  const isRtl = appLang === 'ar';

  const topicSelectId = useId();
  const langSelectId = useId();

  return (
    <div
      className="mx-auto w-full max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 space-y-6 text-start"
      dir={isRtl ? 'rtl' : 'ltr'}
      lang={appLang}
    >
      {/* Page header */}
      <ScrollAnimation variant="fade-down" delay={0}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
          <div>
            <h1 className="text-xl font-bold text-[var(--text-primary)] flex items-center gap-2">
              <BookOpen className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              {isRtl ? 'المكتبة التثقيفية للمرضى' : 'Patient Education Library'}
            </h1>
            <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
              {isRtl
                ? (audience === 'patient'
                    ? 'محتوى تثقيفي سريري معتمد مع تسجيلات صوتية ومصادر طبية موثقة.'
                    : 'جميع المحتويات التثقيفية — بما في ذلك العناصر قيد المراجعة والمرفوضة.')
                : (audience === 'patient'
                    ? 'Approved educational content with audio narration and verified medical sources.'
                    : 'All educational content — including pending and rejected items.')}
            </p>
          </div>
          {(role === 'doctor' || role === 'admin') && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => navigate('/education/generate')}
                className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
              >
                {isRtl ? 'توليد محتوى' : 'Generate'}
              </button>
              {role === 'doctor' && (
                <button
                  type="button"
                  onClick={() => navigate('/education/review')}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-teal-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring"
                >
                  {isRtl ? 'قائمة المراجعة' : 'Review Queue'}
                </button>
              )}
            </div>
          )}
        </div>
      </ScrollAnimation>

      {/* Filters */}
      <ScrollAnimation variant="fade-up" delay={100}>
        <div className="flex flex-wrap items-center gap-3">
          <Filter className="h-4 w-4 text-[var(--text-secondary)] flex-shrink-0" aria-hidden="true" />

          <div className="flex items-center gap-2">
            <label htmlFor={topicSelectId} className="sr-only">Filter by topic</label>
            <select
              id={topicSelectId}
              value={topicFilter}
              onChange={(e) => setTopicFilter(e.target.value)}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)] focus-ring min-h-[44px]"
            >
              <option value="">{isRtl ? 'جميع المواضيع' : 'All Topics'}</option>
              {TOPICS.map((t) => (
                <option key={t} value={t}>{isRtl ? TOPIC_LABELS[t]!.ar : TOPIC_LABELS[t]!.en}</option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor={langSelectId} className="sr-only">Filter by language</label>
            <select
              id={langSelectId}
              value={langFilter}
              onChange={(e) => setLangFilter(e.target.value as ContentLanguage | '')}
              className="rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs text-[var(--text-primary)] focus-ring min-h-[44px]"
            >
              <option value="">{isRtl ? 'جميع اللغات' : 'All Languages'}</option>
              <option value="en">English</option>
              <option value="ar">العربية</option>
            </select>
          </div>
        </div>
      </ScrollAnimation>

      {/* Content grid */}
      <ScrollAnimation variant="fade-up" delay={200}>
        <QueryBoundary
          query={query}
          isEmpty={(data) => data.items.length === 0}
          emptyTitle={isRtl ? 'لم يتم العثور على محتوى' : 'No Content Found'}
          emptyDescription={
            audience === 'patient'
              ? (isRtl ? 'لا يوجد محتوى تثقيفي معتمد يطابق معايير التصفية الحالية.' : 'No approved educational content matches your filters.')
              : (isRtl ? 'لم يتم العثور على محتوى. يمكنك توليد محتوى جديد من قاعدة المعرفة.' : 'No content found. Generate new content from the Knowledge Base.')
          }
          emptyAction={
            role !== 'patient'
              ? { label: isRtl ? 'توليد محتوى جديد' : 'Generate Content', onClick: () => navigate('/education/generate') }
              : undefined
          }
          errorTitle={isRtl ? 'تعذر تحميل مكتبة التثقيف' : 'Could not load education library'}
        >
          {(data) => (
            <section aria-label={`Education content — ${data.total} item${data.total !== 1 ? 's' : ''}`}>
              <p className="mb-4 text-xs text-[var(--text-secondary)]">{data.total} item{data.total !== 1 ? 's' : ''}</p>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.items.map((item, index) => (
                  <ScrollAnimation key={item.content_id} variant="fade-up" delay={index * 70}>
                    <EducationCard item={item} />
                  </ScrollAnimation>
                ))}
              </div>
            </section>
          )}
        </QueryBoundary>
      </ScrollAnimation>
    </div>
  );
};

export default EducationLibraryPage;
