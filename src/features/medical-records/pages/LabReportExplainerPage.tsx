import React from 'react';
import { Activity, FileText, Info } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useDevStore } from '@/dev/dev-store';
import { LabTrendChart } from '../components/LabTrendChart';
import { ReferenceRangeBar } from '../components/ReferenceRangeBar';
import { INITIAL_LAB_TRENDS, INITIAL_VALIDATED_LAB_RESULTS } from '../mocks/medical-records.data';
import { getLabRangeStatus, getLabRangeStatusLabel } from '../models/medical-records';

const LabReportExplainerPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';

  const validatedResults = INITIAL_VALIDATED_LAB_RESULTS.filter((result) => result.reviewStatus === 'validated');
  const glucoseTrend = INITIAL_LAB_TRENDS[0];

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8 text-start">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold text-teal-700 dark:text-teal-400">
            {isAr ? 'التحاليل والملفات الطبية' : 'Files & Lab Results'}
          </p>
          <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">
            {isAr ? 'الشرح البصري لنتائج التحاليل' : 'Visual Lab Report Explainer'}
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">
            {isAr
              ? 'عرض القيم المخبرية المعتمدة ومقارنتها بالنطاق المرجعي وتغيراتها عبر الزيارات.'
              : 'View validated lab values, their report reference ranges and changes across visits.'}
          </p>
        </div>
        <Link
          to="/medical-records/lab-review"
          className="inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring"
        >
          {isAr ? 'العودة لمراجعة الاستخراج' : 'Back to extraction review'}
        </Link>
      </header>

      <div className="flex items-start gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 text-sm text-sky-900 dark:text-sky-100">
        <Info className="mt-0.5 h-5 w-5 shrink-0" />
        <p>
          {isAr
            ? 'يعرض هذا القسم القيم المعتمدة من الطبيب مقارنة بالنطاق المرجعي المطبوع بالتقرير، ولا يُعد تشخيصاً طبياً مستقلاً.'
            : 'This view compares validated values with the reference range printed on a report; it does not diagnose a condition or recommend treatment.'}
        </p>
      </div>

      <section className="space-y-4" aria-labelledby="validated-heading">
        <div className="flex items-center gap-2">
          <FileText className="h-5 w-5 text-teal-700 dark:text-teal-300" />
          <h2 id="validated-heading" className="font-bold text-[var(--text-primary)]">
            {isAr ? 'النتائج المعتمدة' : 'Validated results'}
          </h2>
        </div>
        {validatedResults.length === 0 ? (
          <p className="rounded-2xl border border-[var(--border-default)] p-6 text-sm text-[var(--text-secondary)]">
            {isAr ? 'لا توجد نتائج معتمدة بعد.' : 'No validated results are available yet.'}
          </p>
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {validatedResults.map((result) => {
              const value = result.verifiedValue ?? result.extractedValue;
              const rangeStatus = getLabRangeStatus(value, result.referenceRange);
              return (
                <article key={result.resultId} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h3 className="font-bold text-[var(--text-primary)]">{result.testName}</h3>
                      <p className="mt-1 text-xs text-[var(--text-secondary)]">
                        {isAr ? `تاريخ التقرير: ${result.observedAt} · صفحة ${result.sourcePage}` : `Report date: ${result.observedAt} · Page ${result.sourcePage}`}
                      </p>
                    </div>
                    <span className="rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                      {isAr ? 'معتمد من الطبيب' : 'Doctor-verified extraction'}
                    </span>
                  </div>
                  <div className="my-4 flex items-baseline gap-2">
                    <span className="text-3xl font-bold tabular-nums text-[var(--text-primary)]">{value}</span>
                    <span className="text-sm text-[var(--text-secondary)]">{result.unit}</span>
                  </div>
                  <ReferenceRangeBar value={value} unit={result.unit} range={result.referenceRange} />
                  <p className="mt-3 text-sm leading-6 text-[var(--text-secondary)]">
                    {isAr
                      ? `القيمة المسجلة (${value} ${result.unit}) مقارنة بالنطاق المرجعي (${result.referenceRange.low}–${result.referenceRange.high} ${result.unit}).`
                      : `The recorded value is ${getLabRangeStatusLabel(rangeStatus).toLowerCase()} compared with the reference range (${result.referenceRange.low}–${result.referenceRange.high} ${result.unit}).`}
                  </p>
                  <p className="mt-3 border-t border-[var(--border-default)] pt-3 text-xs text-[var(--text-muted)]">
                    {isAr ? `المصدر: صفحة ${result.sourcePage}` : `Source: page ${result.sourcePage}`} · <bdi dir="ltr">“{result.sourceExcerpt}”</bdi>
                  </p>
                </article>
              );
            })}
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 sm:p-6" aria-labelledby="trend-heading">
        <div className="mb-4 flex items-center gap-2">
          <Activity className="h-5 w-5 text-teal-700 dark:text-teal-300" />
          <h2 id="trend-heading" className="font-bold text-[var(--text-primary)]">
            {isAr ? 'الاتجاه الزمني للتحاليل' : 'Historical trend'}
          </h2>
        </div>
        <div className="grid gap-5 lg:grid-cols-2">
          {INITIAL_LAB_TRENDS.map((trend) => (
            <div key={trend.testName} className="rounded-xl border border-[var(--border-default)] p-4">
              <h3 className="mb-2 font-semibold text-[var(--text-primary)]">{trend.testName}</h3>
              <LabTrendChart trend={trend} />
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5" aria-labelledby="text-summary-heading">
        <h2 id="text-summary-heading" className="font-bold text-[var(--text-primary)]">
          {isAr ? 'البديل النصي للرسم البياني' : 'Text alternative'}
        </h2>
        {glucoseTrend ? (
          <p className="mt-2 text-sm leading-6 text-[var(--text-secondary)]">
            {isAr
              ? `تحتوي سلسلة ${glucoseTrend.testName} على ${glucoseTrend.points.length} زيارات مسجلة. القيم: ${glucoseTrend.points.map((point) => `${point.value} ${glucoseTrend.unit} (${point.date})`).join('؛ ')}. النطاق المرجعي: ${glucoseTrend.referenceRange.low}–${glucoseTrend.referenceRange.high} ${glucoseTrend.unit}.`
              : `The ${glucoseTrend.testName.toLowerCase()} series contains ${glucoseTrend.points.length} visits: ${glucoseTrend.points.map((point) => `${point.value} ${glucoseTrend.unit} on ${point.date}`).join('; ')}. Reference range: ${glucoseTrend.referenceRange.low}–${glucoseTrend.referenceRange.high} ${glucoseTrend.unit}.`}
          </p>
        ) : (
          <p className="mt-2 text-sm text-[var(--text-secondary)]">
            {isAr ? 'لا تتوفر بيانات اتجاه.' : 'No trend data is available.'}
          </p>
        )}
      </section>
    </div>
  );
};

export default LabReportExplainerPage;
