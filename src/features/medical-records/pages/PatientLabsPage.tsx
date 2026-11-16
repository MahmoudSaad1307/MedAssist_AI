import React, { useState } from 'react';
import { FileCheck2, Info, Table, BarChart3 } from 'lucide-react';
import { useDevStore } from '@/dev/dev-store';
import { INITIAL_VALIDATED_LAB_RESULTS } from '../mocks/medical-records.data';
import { ReferenceRangeBar } from '../components/ReferenceRangeBar';

const PatientLabsPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual');

  // SDD §10.2: Unvalidated values NEVER reach a patient
  const validatedResults = INITIAL_VALIDATED_LAB_RESULTS.filter((r) => r.reviewStatus === 'validated');

  return (
    <div className="max-w-5xl space-y-6 text-start">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <FileCheck2 className="h-6 w-6 text-teal-600" />
            <span>{isAr ? 'نتائج تحاليلي المعتمدة' : 'My Validated Lab Results'}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {isAr
              ? 'جميع القيم والشروحات المعروضة هنا تمت مراجعتها واعتمادها من الطبيب المختص.'
              : 'All values and explanations shown here have been verified by a physician.'}
          </p>
        </div>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setViewMode('visual')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
              viewMode === 'visual' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'
            }`}
          >
            <BarChart3 className="h-3.5 w-3.5" />
            <span>{isAr ? 'عرض بصري' : 'Visual'}</span>
          </button>
          <button
            type="button"
            onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${
              viewMode === 'table' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'
            }`}
          >
            <Table className="h-3.5 w-3.5" />
            <span>{isAr ? 'جدول نصي' : 'Data Table'}</span>
          </button>
        </div>
      </div>

      <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 flex items-start gap-3 text-xs text-sky-900 dark:text-sky-100">
        <Info className="h-4 w-4 shrink-0 mt-0.5" />
        <span>
          {isAr
            ? 'هذا العرض التوضيحي يقارن نتائجك بالنطاق المرجعي المطبوع بالتقرير الطبي، ولا يُعد تشخيصاً طبياً مستقلاً.'
            : 'This view compares validated values against printed reference ranges and is not an independent diagnosis.'}
        </span>
      </div>

      {viewMode === 'table' ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] overflow-hidden">
          <table className="w-full text-xs text-start">
            <thead className="bg-[var(--surface-subtle)] border-b border-[var(--border-default)]">
              <tr>
                <th className="p-3.5 font-bold">{isAr ? 'التحليل' : 'Test'}</th>
                <th className="p-3.5 font-bold">{isAr ? 'القيمة المعتمدة' : 'Value'}</th>
                <th className="p-3.5 font-bold">{isAr ? 'النطاق المرجعي' : 'Reference Range'}</th>
                <th className="p-3.5 font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {validatedResults.map((r) => (
                <tr key={r.resultId}>
                  <td className="p-3.5 font-bold">{r.testName}</td>
                  <td className="p-3.5 font-mono">
                    <bdi dir="ltr">{r.verifiedValue ?? r.extractedValue} {r.unit}</bdi>
                  </td>
                  <td className="p-3.5 font-mono">
                    <bdi dir="ltr">{r.referenceRange.low} – {r.referenceRange.high} {r.unit}</bdi>
                  </td>
                  <td className="p-3.5">{r.observedAt}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {validatedResults.map((result) => (
            <div key={result.resultId} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">{result.testName}</h2>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'معتمد من الطبيب' : 'Doctor Verified'}
                </span>
              </div>
              <ReferenceRangeBar
                value={result.verifiedValue ?? result.extractedValue}
                unit={result.unit}
                range={result.referenceRange}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PatientLabsPage;
