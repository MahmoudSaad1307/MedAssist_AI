import React, { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ApiError } from '@/core/api/api-error';
import { getErrorMessage } from '@/core/api/error-messages';
import { EmptyState } from '@/shared/ui/EmptyState';
import { ErrorState } from '@/shared/ui/ErrorState';
import { useDecideExplanation, useDocument, useExplanation, useGenerateExplanation, useTrend, useValidatedObservations } from '../api/medical-records.queries';
import { useActivePatientId } from '../api/use-active-patient-id';
import { canChartAsOneSeries } from '../models/lab-logic';
import { buildLabPageLink, resolveLabPatientId } from '../models/lab-links';
import type { ValidatedObservation } from '../models/medical-records';
import { LabTrendChart } from '../components/LabTrendChart';
import { PatientPicker } from '../components/PatientPicker';
import { ReferenceRangeBar } from '../components/ReferenceRangeBar';
import { ExplanationDraftCard } from '../components/ExplanationDraftCard';

const TrendSeries: React.FC<{ observations: ValidatedObservation[]; seriesName: string }> = ({ observations, seriesName }) => {
  const { t } = useTranslation('medicalRecordsLab');
  const first = observations[0];
  const trendQuery = useTrend(first?.patient_id ?? '', first?.canonical_test_key ?? '', Boolean(first));
  if (trendQuery.isLoading) return <p role="status">{t('states.loadingTrend')}</p>;
  if (trendQuery.isError) return <ErrorState error={trendQuery.error} title={t('states.errorTitle')} onRetry={() => void trendQuery.refetch()} />;
  const trend = trendQuery.data?.items ?? [];
  if (!canChartAsOneSeries(observations)) return <p role="status" className="text-sm">{t('chart.mixedUnits')}</p>;
  if (trend.length === 0) return <p className="text-sm text-[var(--text-secondary)]">{t('chart.empty')}</p>;
  if (!canChartAsOneSeries(trend)) return <p role="status" className="text-sm">{t('chart.mixedUnits')}</p>;
  return <LabTrendChart observations={trend} seriesName={seriesName} />;
};

const LabReportExplainerPage: React.FC = () => {
  const { t, i18n } = useTranslation('medicalRecordsLab');
  const { t: shared } = useTranslation('medicalRecords');
  const [searchParams, setSearchParams] = useSearchParams();
  const [decisionError, setDecisionError] = useState('');
  const activePatientId = useActivePatientId();
  const language = i18n.language === 'ar' ? 'ar' : 'en';
  const documentId = searchParams.get('documentId') ?? '';
  // The document named in the link decides the patient, so `?patient=` is not needed by hand.
  const linkedDocumentQuery = useDocument(documentId, Boolean(documentId));
  const resolvingPatient = Boolean(documentId) && linkedDocumentQuery.isLoading;
  const patientId = resolveLabPatientId({ documentPatientId: linkedDocumentQuery.data?.patient_id, resolving: resolvingPatient, activePatientId });
  const observationsQuery = useValidatedObservations(patientId);
  const observations = useMemo(() => observationsQuery.data?.items ?? [], [observationsQuery.data?.items]);
  const grouped = useMemo(() => {
    const groups = new Map<string, ValidatedObservation[]>();
    observations.forEach((item) => {
      const key = item.canonical_test_key;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    });
    return [...groups.entries()];
  }, [observations]);
  const availableDocuments = useMemo(() => [...new Map(observations.map((item) => [item.document_id, item])).values()], [observations]);
  const selectedDocumentId = availableDocuments.some((item) => item.document_id === documentId) ? documentId : availableDocuments[0]?.document_id ?? '';
  const selectedDocumentQuery = useDocument(selectedDocumentId, Boolean(selectedDocumentId));
  const explanationQuery = useExplanation(patientId, selectedDocumentId, Boolean(selectedDocumentId), language);
  const generateMutation = useGenerateExplanation();
  const decideMutation = useDecideExplanation();
  const explanation = explanationQuery.data ?? null;
  const noSources = generateMutation.error instanceof ApiError && generateMutation.error.code === 'NO_SOURCES_FOUND';

  const selectDocument = (value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set('documentId', value); else next.delete('documentId');
    setSearchParams(next);
  };

  const decide = async (decision: 'approve' | 'reject' | 'edit', reason: string | null, editedText?: string) => {
    if (!explanation) return;
    setDecisionError('');
    try {
      await decideMutation.mutateAsync({ explanation_id: explanation.explanation_id, decision, reason, ...(editedText === undefined ? {} : { edited_text: editedText }) });
      await explanationQuery.refetch();
    } catch (error) {
      setDecisionError(error instanceof ApiError && error.code === 'EXPLANATION_STALE' ? getErrorMessage(error) : t('explainer.decisionFailed'));
      throw error;
    }
  };

  if (resolvingPatient || observationsQuery.isLoading) return <div role="status" aria-live="polite" className="p-6">{t('states.loadingObservations')}</div>;
  if (observationsQuery.isError) return <ErrorState error={observationsQuery.error} title={t('states.errorTitle')} onRetry={() => void observationsQuery.refetch()} />;

  return <div className="mx-auto max-w-7xl space-y-6 p-4 sm:p-6 lg:p-8">
    <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h1 className="text-2xl font-bold text-[var(--text-primary)]">{t('explainer.title')}</h1><p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">{t('explainer.intro')}</p></div>
      <Link to={buildLabPageLink('lab-review', { documentId: selectedDocumentId, patientId })} className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-semibold">{t('explainer.backToReview')}</Link>
    </header>
    <section className="rounded-xl border border-amber-500/40 p-4 text-sm"><p className="font-semibold">{shared('messages.decisionSupportOnly')}</p></section>
    {(!documentId || !patientId) && <PatientPicker />}
    {!patientId ? null : observations.length === 0 ? <EmptyState title={t('states.noValidatedTitle')} description={shared('messages.noValidatedObservations')} /> : <>
      <section className="space-y-4" aria-labelledby="validated-observations-heading">
        <h2 id="validated-observations-heading" className="font-bold">{t('explainer.validatedHeading')}</h2>
        <div className="grid gap-4 lg:grid-cols-2">
          {observations.map((observation) => <article key={observation.observation_id} className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
            <div className="flex flex-wrap items-start justify-between gap-2"><h3 className="font-semibold">{observation.test_name}</h3><span className="rounded-full border border-teal-600/40 px-2.5 py-1 text-xs font-semibold">{shared('reviewStatus.verified')}</span></div>
            <p className="text-2xl font-bold tabular-nums">{new Intl.NumberFormat(i18n.language).format(observation.value_number)} <span className="text-sm font-medium">{observation.unit}</span></p>
            <p className="text-xs text-[var(--text-secondary)]">{t('explainer.observedOn', { date: new Intl.DateTimeFormat(i18n.language, { dateStyle: 'medium' }).format(new Date(`${observation.observed_on}T12:00:00`)) })}</p>
            <ReferenceRangeBar value={observation.value_number} unit={observation.unit} range={{ low: observation.low, high: observation.high, text: null }} />
          </article>)}
        </div>
      </section>
      <section className="space-y-4" aria-labelledby="trends-heading">
        <h2 id="trends-heading" className="font-bold">{t('explainer.trendsHeading')}</h2>
        <div className="grid gap-5 lg:grid-cols-2">{grouped.map(([key, items]) => <article key={key} className="space-y-3 rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"><h3 className="font-semibold">{items[0]?.test_name ?? key}</h3><TrendSeries observations={items} seriesName={items[0]?.test_name ?? key} /></article>)}</div>
      </section>
      <section className="space-y-3" aria-labelledby="explanation-heading">
        <h2 id="explanation-heading" className="font-bold">{t('explainer.explanationHeading')}</h2>
        <label htmlFor="explanation-document" className="block text-sm font-semibold">{t('explainer.documentSelector')}</label>
        <select id="explanation-document" value={selectedDocumentId} onChange={(event) => selectDocument(event.target.value)} className="min-h-11 w-full max-w-xl rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-sm">
          {availableDocuments.map((item) => <option key={item.document_id} value={item.document_id}>{item.document_id}</option>)}
        </select>
        {selectedDocumentQuery.data && <p className="text-xs text-[var(--text-secondary)]">{selectedDocumentQuery.data.file_name}</p>}
        {decisionError && <p role="alert" className="text-sm text-rose-700">{decisionError}</p>}
        {generateMutation.isError && !noSources && <p role="alert" className="text-sm text-rose-700">{getErrorMessage(generateMutation.error)}</p>}
        {explanationQuery.isLoading ? <p role="status">{t('states.loadingExplanation')}</p> : explanationQuery.isError ? <ErrorState error={explanationQuery.error} title={t('states.errorTitle')} onRetry={() => void explanationQuery.refetch()} /> : <ExplanationDraftCard explanation={explanation} generating={generateMutation.isPending} deciding={decideMutation.isPending} noSources={noSources} audience="doctor" onGenerate={() => { if (selectedDocumentId) generateMutation.mutate({ patient_id: patientId, document_id: selectedDocumentId, language }); }} onDecide={decide} />}
      </section>
    </>}
  </div>;
};

export default LabReportExplainerPage;
