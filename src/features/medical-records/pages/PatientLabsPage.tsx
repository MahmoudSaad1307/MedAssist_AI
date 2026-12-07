import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FileCheck2, Info, Table, BarChart3 } from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { useValidatedObservations } from '../api/medical-records.queries';
import { ReferenceRangeBar } from '../components/ReferenceRangeBar';
import { PatientExplanation } from '../components/PatientExplanation';

const PatientLabsPage: React.FC = () => {
  const { i18n } = useTranslation();
  const { t: tLab } = useTranslation('medicalRecordsLab');
  const isAr = i18n.language === 'ar';
  const { user } = useAuthStore();
  const patientId = user?.patient_id ?? '';
  const [viewMode, setViewMode] = useState<'visual' | 'table'>('visual');

  // Only observations a doctor has validated are ever returned by this query.
  const query = useValidatedObservations(patientId);
  const results = query.data?.items ?? [];
  // One explanation per report that has at least one validated value.
  const reports = [...new Map(results.map((r) => [r.document_id, r.observed_on])).entries()];
  const fmt = (n: number) => new Intl.NumberFormat(i18n.language).format(n);

  return (
    <div className="max-w-5xl space-y-6 text-start">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-extrabold">
            <FileCheck2 className="h-6 w-6 text-teal-600" aria-hidden="true" />
            <span>{isAr ? 'نتائج تحاليلي المعتمدة' : 'My Validated Lab Results'}</span>
          </h1>
          <p className="mt-1 text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'تظهر هنا فقط القيم التي راجعها الطبيب واعتمدها.'
              : 'Only values that a doctor has reviewed and validated appear here.'}
          </p>
        </div>
        <div className="flex gap-2" role="group" aria-label={isAr ? 'طريقة العرض' : 'View mode'}>
          <button type="button" aria-pressed={viewMode === 'visual'} onClick={() => setViewMode('visual')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${viewMode === 'visual' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'}`}>
            <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAr ? 'عرض بصري' : 'Visual'}</span>
          </button>
          <button type="button" aria-pressed={viewMode === 'table'} onClick={() => setViewMode('table')}
            className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-bold ${viewMode === 'table' ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)]'}`}>
            <Table className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isAr ? 'جدول نصي' : 'Data table'}</span>
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4 text-xs text-sky-900 dark:text-sky-100">
        <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <span>
          {isAr
            ? 'هذا العرض يقارن نتائجك بالنطاق المرجعي المطبوع في التقرير، وليس تشخيصاً طبياً. اسأل طبيبك عن معنى النتائج.'
            : 'This view compares your values with the reference range printed on the report. It is not a diagnosis. Ask your doctor what the results mean.'}
        </span>
      </div>

      {query.isLoading && <p role="status">{isAr ? 'جارٍ التحميل…' : 'Loading…'}</p>}
      {query.isError && <p role="alert">{isAr ? 'تعذر تحميل النتائج. حاول مرة أخرى.' : 'Your results could not be loaded. Please try again.'}</p>}
      {query.isSuccess && results.length === 0 && (
        <p className="rounded-2xl border border-[var(--border-default)] p-5 text-sm">
          {isAr ? 'لا توجد نتائج معتمدة بعد.' : 'No validated results yet.'}
        </p>
      )}

      {query.isSuccess && results.length > 0 && (viewMode === 'table' ? (
        <div className="overflow-x-auto rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]">
          <table className="w-full text-start text-xs">
            <caption className="sr-only">{isAr ? 'النتائج المعتمدة' : 'Validated lab results'}</caption>
            <thead className="border-b border-[var(--border-default)] bg-[var(--surface-subtle)]">
              <tr>
                <th scope="col" className="p-3.5 font-bold">{isAr ? 'التحليل' : 'Test'}</th>
                <th scope="col" className="p-3.5 font-bold">{isAr ? 'القيمة' : 'Value'}</th>
                <th scope="col" className="p-3.5 font-bold">{isAr ? 'النطاق المرجعي' : 'Reference range'}</th>
                <th scope="col" className="p-3.5 font-bold">{isAr ? 'التاريخ' : 'Date'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border-subtle)]">
              {results.map((r) => (
                <tr key={r.observation_id}>
                  <th scope="row" className="p-3.5 text-start font-bold">{r.test_name}</th>
                  <td className="p-3.5 font-mono"><bdi dir="ltr">{fmt(r.value_number)} {r.unit}</bdi></td>
                  <td className="p-3.5 font-mono">
                    <bdi dir="ltr">
                      {r.low === null ? '—' : fmt(r.low)} – {r.high === null ? '—' : fmt(r.high)} {r.unit}
                    </bdi>
                  </td>
                  <td className="p-3.5">{r.observed_on}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {results.map((r) => (
            <section key={r.observation_id} aria-label={r.test_name}
              className="space-y-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold">{r.test_name}</h2>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'معتمد من الطبيب' : 'Doctor validated'}
                </span>
              </div>
            <ReferenceRangeBar value={r.value_number} unit={r.unit} range={{ low: r.low, high: r.high, text: null }} />            </section>
          ))}
        </div>
      ))}

      {query.isSuccess && reports.length > 0 && (
        <section aria-labelledby="patient-explanations-heading" className="space-y-3">
          <h2 id="patient-explanations-heading" className="text-lg font-bold">{tLab('patient.heading')}</h2>
          {reports.map(([documentId, observedOn]) => (
            <PatientExplanation key={documentId} patientId={patientId} documentId={documentId} observedOn={observedOn} />
          ))}
        </section>
      )}
    </div>
  );
};

export default PatientLabsPage;