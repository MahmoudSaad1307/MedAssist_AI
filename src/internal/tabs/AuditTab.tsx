import { useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { env } from '@/core/config/env';
import { consoleApi, type AuditEventRecord } from '../console.api';

export function AuditTab() {
  const [events, setEvents] = useState<AuditEventRecord[]>([]);
  const [actor, setActor] = useState('');
  const [action, setAction] = useState('');
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setError(null);
    try {
      const res = await consoleApi.listAudit({
        actor: actor.trim() || undefined,
        action: action.trim() || undefined,
        limit: 200,
      });
      setEvents(res.events);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load audit events');
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const exportCsv = async () => {
    const params = new URLSearchParams({ format: 'csv', limit: '500' });
    if (actor.trim()) params.set('actor', actor.trim());
    if (action.trim()) params.set('action', action.trim());
    const base = env.apiBaseUrl.replace(/\/+$/, '');
    const resp = await fetch(`${base}/api/internal/audit?${params.toString()}`, {
      credentials: 'include',
    });
    if (!resp.ok) {
      setError('Failed to export audit CSV');
      return;
    }
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'medassist_audit_log.csv';
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Audit Trail</h2>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="text"
            value={actor}
            onChange={(e) => setActor(e.target.value)}
            placeholder="Filter actor..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <input
            type="text"
            value={action}
            onChange={(e) => setAction(e.target.value)}
            placeholder="Filter action..."
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            onClick={() => void load()}
            className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
          >
            Search
          </button>
          <button
            type="button"
            onClick={() => void exportCsv()}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </button>
        </div>
      </div>

      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">{error}</div>}

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Logged At</th>
              <th className="px-4 py-2.5">Actor</th>
              <th className="px-4 py-2.5">Action</th>
              <th className="px-4 py-2.5">Workflow</th>
              <th className="px-4 py-2.5">Entity</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {events.map((ev) => (
              <tr key={ev.audit_id} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-mono text-slate-500">{ev.logged_at}</td>
                <td className="px-4 py-2 font-mono text-slate-800">{ev.actor}</td>
                <td className="px-4 py-2 font-medium text-slate-800">{ev.action}</td>
                <td className="px-4 py-2 text-slate-600">{ev.workflow_id}</td>
                <td className="px-4 py-2 font-mono text-slate-600">
                  {ev.entity_type ? `${ev.entity_type}:${ev.entity_id ?? ''}` : '-'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
