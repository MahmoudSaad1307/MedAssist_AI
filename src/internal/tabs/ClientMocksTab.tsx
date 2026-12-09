import { defaultEndpointsConfig, type EndpointMode } from '@/core/api/endpoints.config';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';

export function ClientMocksTab() {
  const {
    latencyMs,
    forcedErrorCode,
    endpointModes,
    setLatencyMs,
    setForcedErrorCode,
    setEndpointMode,
    setAllEndpointModes,
    resetEndpointsToDefault,
  } = useMockSettingsStore();

  if (!__MOCKS_ENABLED__) {
    return null;
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-slate-900">Local Client Mock Controls (Dev Build Only)</h2>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setAllEndpointModes('real')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
          >
            All Live (Real API)
          </button>
          <button
            type="button"
            onClick={() => setAllEndpointModes('mock')}
            className="rounded-lg border border-slate-300 bg-white px-2.5 py-1 text-xs font-medium text-slate-700"
          >
            All Local Stub
          </button>
          <button
            type="button"
            onClick={resetEndpointsToDefault}
            className="rounded-lg bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
          >
            Reset Defaults
          </button>
        </div>
      </div>

      <div className="grid gap-4 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2">
        <div>
          <label className="block text-xs font-medium text-slate-600" htmlFor="mock-latency">
            Simulated Network Latency (ms)
          </label>
          <input
            id="mock-latency"
            type="number"
            min={0}
            max={10000}
            value={latencyMs}
            onChange={(e) => setLatencyMs(Number(e.target.value) || 0)}
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-slate-600" htmlFor="mock-error">
            Forced Error Code
          </label>
          <input
            id="mock-error"
            type="text"
            value={forcedErrorCode ?? ''}
            onChange={(e) => setForcedErrorCode(e.target.value || null)}
            placeholder="None (e.g. TIMEOUT, INTERNAL_ERROR)"
            className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          />
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
        <table className="min-w-full divide-y divide-slate-200 text-xs">
          <thead className="bg-slate-50 text-left font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-2">Endpoint ID</th>
              <th className="px-4 py-2">Path</th>
              <th className="px-4 py-2">Mode</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {Object.entries(defaultEndpointsConfig).map(([id, def]) => (
              <tr key={id}>
                <td className="px-4 py-2 font-mono text-slate-800">{id}</td>
                <td className="px-4 py-2 font-mono text-slate-500">{def.path}</td>
                <td className="px-4 py-2">
                  <select
                    value={endpointModes[id] ?? def.mode}
                    onChange={(e) => setEndpointMode(id, e.target.value as EndpointMode)}
                    className="rounded border border-slate-300 px-2 py-1 text-xs"
                  >
                    <option value="real">real</option>
                    <option value="mock">mock</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
