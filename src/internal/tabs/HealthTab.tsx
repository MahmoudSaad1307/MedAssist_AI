import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { consoleApi, type InternalHealthResponse } from '../console.api';

export function HealthTab() {
  const [data, setData] = useState<InternalHealthResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      setData(await consoleApi.getHealth());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load health status');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-base font-semibold text-slate-900">Service & Infrastructure Health</h2>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      {data && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Database ({data.database.mode})</div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${data.database.ok ? 'bg-emerald-500' : 'bg-red-500'}`}
              />
              <span className="text-sm font-semibold text-slate-900">
                {data.database.ok ? 'Connected' : data.database.error || 'Error'}
              </span>
            </div>
            {data.database.latency_ms !== undefined && (
              <div className="mt-1 text-xs text-slate-500">Latency: {data.database.latency_ms} ms</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Object Storage ({data.storage.mode})</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">PHI: {data.storage.phi_bucket}</div>
            <div className="mt-1 text-xs text-slate-500">Public: {data.storage.public_bucket}</div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">Mazen Service</div>
            <div className="mt-1 flex items-center gap-2">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  !data.mazen.configured ? 'bg-amber-400' : data.mazen.ok ? 'bg-emerald-500' : 'bg-red-500'
                }`}
              />
              <span className="text-sm font-semibold text-slate-900">
                {!data.mazen.configured ? 'Not Configured' : data.mazen.ok ? 'Healthy' : data.mazen.error || 'Down'}
              </span>
            </div>
            {data.mazen.latency_ms !== undefined && (
              <div className="mt-1 text-xs text-slate-500">Ping: {data.mazen.latency_ms} ms</div>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="text-xs font-medium text-slate-500">AI & Runtime Modes</div>
            <div className="mt-1 text-sm font-semibold text-slate-900">
              AI: {data.ai.ai_mode} / TTS: {data.ai.tts_mode}
            </div>
            <div className="mt-1 text-xs text-slate-500">
              Model: {data.ai.model_name} ({data.ai.llm_configured ? 'Key Set' : 'No Key'})
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
