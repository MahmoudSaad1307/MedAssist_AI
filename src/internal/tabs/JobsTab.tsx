import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleApi, type JobRecord } from '../console.api';

export function JobsTab() {
  const [medJobs, setMedJobs] = useState<JobRecord[]>([]);
  const [knowJobs, setKnowJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await consoleApi.listJobs();
      setMedJobs(res.medical_documents);
      setKnowJobs(res.knowledge_documents);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load jobs');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const handleSweep = async () => {
    setError(null);
    setMsg(null);
    try {
      const res = await consoleApi.sweepJobs(15);
      setMsg(`Swept stale jobs: ${res.medical_documents_reset} medical, ${res.knowledge_documents_reset} knowledge.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to sweep jobs');
    }
  };

  const handleRetry = async (documentId: string) => {
    setError(null);
    setMsg(null);
    try {
      await consoleApi.retryJob(documentId);
      setMsg(`Re-queued document ${documentId}.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Failed to retry ${documentId}`);
    }
  };

  const allJobs = [...medJobs, ...knowJobs];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Worker & Ingestion Jobs</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void handleSweep()}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-amber-700"
          >
            Sweep Stale (&gt;15m)
          </button>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {msg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-700">{msg}</div>}
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Document ID</th>
              <th className="px-4 py-2.5">Type</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5">Step / Topic</th>
              <th className="px-4 py-2.5">Error</th>
              <th className="px-4 py-2.5">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {allJobs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No document jobs found.
                </td>
              </tr>
            )}
            {allJobs.map((job) => (
              <tr key={`${job.kind}-${job.document_id}`} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-mono text-slate-800">{job.document_id}</td>
                <td className="px-4 py-2 text-slate-600">{job.kind}</td>
                <td className="px-4 py-2 font-medium text-slate-800">{job.status}</td>
                <td className="px-4 py-2 text-slate-600">{job.processing_step || job.topic || '-'}</td>
                <td className="px-4 py-2 text-red-600">{job.error_message || '-'}</td>
                <td className="px-4 py-2">
                  <button
                    type="button"
                    onClick={() => void handleRetry(job.document_id)}
                    className="rounded border border-slate-300 px-2 py-0.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    Retry
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
