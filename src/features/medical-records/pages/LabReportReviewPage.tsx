import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileSearch, ShieldCheck } from 'lucide-react';
import { Link } from 'react-router-dom';
import { INITIAL_LAB_RESULTS } from '../mocks/medical-records.data';
import type { ExtractedLabResult, LabResultReviewStatus } from '../models/medical-records';

const LabReportReviewPage: React.FC = () => {
  const [results, setResults] = useState<ExtractedLabResult[]>(INITIAL_LAB_RESULTS);
  const [draftValues, setDraftValues] = useState<Record<string, string>>(
    Object.fromEntries(INITIAL_LAB_RESULTS.map((result) => [result.resultId, String(result.extractedValue)]))
  );

  const pendingCount = useMemo(
    () => results.filter((result) => result.reviewStatus === 'pending-review').length,
    [results]
  );
  const reviewStats = useMemo(() => {
    const verified = results.filter((result) => result.reviewStatus === 'validated');
    const exactMatches = verified.filter(
      (result) => result.verifiedValue === result.extractedValue
    ).length;
    return {
      verified: verified.length,
      exactMatches,
      corrected: verified.length - exactMatches,
      flagged: results.filter((result) => result.reviewStatus === 'flagged').length,
    };
  }, [results]);

  const updateStatus = (resultId: string, reviewStatus: LabResultReviewStatus) => {
    const draftValue = draftValues[resultId]?.trim() ?? '';
    const verifiedValue = Number(draftValue);
    if (reviewStatus === 'validated' && (!draftValue || !Number.isFinite(verifiedValue))) return;

    setResults((current) => current.map((result) => result.resultId === resultId
      ? { ...result, reviewStatus, ...(reviewStatus === 'validated' ? { verifiedValue } : {}) }
      : result));
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-6 lg:p-8">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-[0.16em] text-teal-700 dark:text-teal-400">Marwan · Files & Lab Results</p>
          <h1 className="mt-2 text-2xl font-bold text-[var(--text-primary)]">Lab Extraction Review</h1>
          <p className="mt-1 max-w-2xl text-sm text-[var(--text-secondary)]">Compare each extracted value with its original report text. Correct OCR mistakes before marking a result as verified.</p>
        </div>
        <Link to="/medical-records/lab-explainer" className="inline-flex items-center justify-center rounded-xl border border-[var(--border-default)] px-4 py-2.5 text-sm font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring">Open visual explainer</Link>
      </header>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-900 dark:text-amber-100">
        <AlertTriangle className="h-5 w-5 shrink-0" />
        <p><strong>Human verification required.</strong> OCR/AI-extracted numbers are not trusted until a doctor checks the original source.</p>
        <span className="ms-auto rounded-lg bg-[var(--surface-card)] px-3 py-1.5 text-xs font-bold">{pendingCount} pending</span>
      </div>

      <section className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Extraction review summary">
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"><p className="text-xs text-[var(--text-secondary)]">Human-verified values</p><p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{reviewStats.verified}</p></div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"><p className="text-xs text-[var(--text-secondary)]">Matched original extraction</p><p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{reviewStats.exactMatches}</p></div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"><p className="text-xs text-[var(--text-secondary)]">Human corrections</p><p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{reviewStats.corrected}</p></div>
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4"><p className="text-xs text-[var(--text-secondary)]">Flagged for correction</p><p className="mt-1 text-2xl font-bold tabular-nums text-[var(--text-primary)]">{reviewStats.flagged}</p></div>
      </section>
      <p className="text-xs text-[var(--text-muted)]">These are review-session counts, not a validated model-accuracy score. A proper accuracy report must compare OCR output with manually labelled source values across a representative synthetic test set.</p>

      <div className="space-y-4">
        {results.map((result) => {
          const valueText = draftValues[result.resultId] ?? String(result.extractedValue);
          const canValidate = valueText.trim().length > 0 && Number.isFinite(Number(valueText));
          return (
            <article key={result.resultId} className="overflow-hidden rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border-default)] px-5 py-4">
                <div>
                  <h2 className="font-bold text-[var(--text-primary)]">{result.testName}</h2>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">Source document: sample-cbc-report.pdf · Page {result.sourcePage} · {result.observedAt}</p>
                </div>
                {result.reviewStatus === 'validated' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="h-4 w-4" /> Verified extraction</span>
                ) : result.reviewStatus === 'flagged' ? (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4" /> Flagged for correction</span>
                ) : (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-slate-500/10 px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)]"><FileSearch className="h-4 w-4" /> Awaiting review</span>
                )}
              </div>

              <div className="grid gap-4 p-5 lg:grid-cols-2">
                <section className="rounded-xl bg-[var(--surface-subtle)] p-4" aria-label="Original source report text">
                  <p className="text-xs font-bold uppercase tracking-wide text-[var(--text-secondary)]">Original source · page {result.sourcePage}</p>
                  <pre className="mt-3 whitespace-pre-wrap break-words font-mono text-sm leading-6 text-[var(--text-primary)]">{result.sourceExcerpt}</pre>
                  <p className="mt-3 text-xs text-[var(--text-muted)]">Check the value, decimal point and unit against the original PDF/image.</p>
                </section>

                <section className="space-y-3" aria-label="Extracted lab value">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div className="rounded-xl border border-[var(--border-default)] p-3">
                      <p className="text-xs text-[var(--text-secondary)]">AI/OCR extracted value</p>
                      <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">{result.extractedValue} <span className="text-sm font-medium">{result.unit}</span></p>
                    </div>
                    <div className="rounded-xl border border-[var(--border-default)] p-3">
                      <p className="text-xs text-[var(--text-secondary)]">Reference range from report</p>
                      <p className="mt-1 text-xl font-bold tabular-nums text-[var(--text-primary)]">{result.referenceRange.low}–{result.referenceRange.high}</p>
                    </div>
                  </div>
                  <label className="block text-xs font-semibold text-[var(--text-secondary)]">Verified value (edit if extraction is wrong)
                    <div className="mt-1.5 flex items-center gap-2">
                      <input
                        type="number"
                        step="any"
                        value={valueText}
                        onChange={(event) => setDraftValues((current) => ({ ...current, [result.resultId]: event.target.value }))}
                        aria-label={`Verified value for ${result.testName}`}
                        className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2.5 text-sm text-[var(--text-primary)] focus-ring"
                      />
                      <span className="min-w-16 text-sm text-[var(--text-secondary)]">{result.unit}</span>
                    </div>
                  </label>
                  {result.reviewStatus === 'validated' && <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">Verified value saved in this demo: {result.verifiedValue} {result.unit}</p>}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <button type="button" onClick={() => updateStatus(result.resultId, 'validated')} disabled={!canValidate} className="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-3.5 py-2.5 text-xs font-semibold text-white hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-50 focus-ring">
                      <ShieldCheck className="h-4 w-4" /> Verify extraction
                    </button>
                    <button type="button" onClick={() => updateStatus(result.resultId, 'flagged')} className="rounded-xl border border-[var(--border-default)] px-3.5 py-2.5 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring">Flag for correction</button>
                  </div>
                </section>
              </div>
            </article>
          );
        })}
      </div>

      <p className="rounded-xl border border-[var(--border-default)] p-4 text-xs leading-5 text-[var(--text-secondary)]">
        This action verifies the extracted data only. It does not approve a diagnosis, treatment, or patient-facing AI content. The shared doctor approval gate and persistent audit log must be connected through the team API contract.
      </p>
    </div>
  );
};

export default LabReportReviewPage;
