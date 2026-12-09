import { useEffect, useState } from 'react';
import { consoleApi, type AuditEventRecord } from '../console.api';

export function AiRunsTab() {
  const [runs, setRuns] = useState<AuditEventRecord[]>([]);
  const [workflowFilter, setWorkflowFilter] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async (wf?: string) => {
    setError(null);
    try {
      const res = await consoleApi.listAiRuns(wf?.trim() || undefined);
      setRuns(res.runs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load AI runs');
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">AI Workflow Executions</h2>
        <div className="flex items-center gap-2">
          <input
            type="text"
            value={workflowFilter}
            onChange={(e) => setWorkflowFilter(e.target.value)}
            placeholder="Filter workflow_id..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => void load(workflowFilter)}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Filter
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Timestamp</th>
              <th className="px-4 py-2.5">Workflow</th>
              <th className="px-4 py-2.5">Action</th>
              <th className="px-4 py-2.5">Model</th>
              <th className="px-4 py-2.5">Prompt Version</th>
              <th className="px-4 py-2.5">Actor</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {runs.length === 0 && (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-slate-400">
                  No AI run records yet.
                </td>
              </tr>
            )}
            {runs.map((run) => (
              <tr key={run.audit_id} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-mono text-slate-500">{run.logged_at}</td>
                <td className="px-4 py-2 font-medium text-slate-800">{run.workflow_id}</td>
                <td className="px-4 py-2 text-slate-700">{run.action}</td>
                <td className="px-4 py-2 font-mono text-slate-700">{run.model || '-'}</td>
                <td className="px-4 py-2 font-mono text-slate-600">{run.prompt_version || '-'}</td>
                <td className="px-4 py-2 font-mono text-slate-600">{run.actor}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
