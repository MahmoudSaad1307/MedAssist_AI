import { useEffect, useState } from 'react';
import { consoleApi } from '../console.api';

export function ConfigTab() {
  const [config, setConfig] = useState<Record<string, unknown>>({});
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consoleApi
      .getConfig()
      .then((res) => setConfig(res.config))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load config'));
  }, []);

  const entries = Object.entries(config);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Gateway Configuration (Masked)</h2>
        <span className="text-xs text-slate-500">Secrets redacted server-side to ****last4</span>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2.5">Setting</th>
              <th className="px-4 py-2.5">Effective Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 font-mono">
            {entries.map(([key, val]) => (
              <tr key={key} className="hover:bg-slate-50">
                <td className="px-4 py-2 font-medium text-slate-700">{key}</td>
                <td className="px-4 py-2 text-slate-600 break-all">
                  {Array.isArray(val) ? JSON.stringify(val) : String(val)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
