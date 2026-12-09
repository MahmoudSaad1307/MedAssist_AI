import { useState } from 'react';
import { getCsrfTokenFromCookie } from '@/core/api/api-client';
import { env } from '@/core/config/env';
import { useConsoleStore } from '../console.store';

export function ApiTesterTab() {
  const { sandboxToken } = useConsoleStore();
  const [method, setMethod] = useState<'GET' | 'POST' | 'PUT' | 'DELETE'>('GET');
  const [path, setPath] = useState('/api/auth/me');
  const [useSandbox, setUseSandbox] = useState(true);
  const [bodyText, setBodyText] = useState('{}');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{
    status: number;
    durationMs: number;
    body: string;
  } | null>(null);

  const sendRequest = async () => {
    setLoading(true);
    const start = performance.now();
    try {
      const headers = new Headers({ 'Content-Type': 'application/json' });
      const csrf = getCsrfTokenFromCookie();
      if (method !== 'GET' && csrf) headers.set('X-CSRF-Token', csrf);
      if (useSandbox) {
        headers.set('X-MedAssist-Sandbox', '1');
        if (sandboxToken) headers.set('Authorization', `Bearer ${sandboxToken}`);
      }
      const cleanPath = path.startsWith('/') ? path : `/${path}`;
      const base = env.apiBaseUrl.replace(/\/+$/, '');
      const resp = await fetch(`${base}${cleanPath}`, {
        method,
        credentials: 'include',
        headers,
        body: method === 'GET' ? undefined : bodyText,
      });
      const text = await resp.text();
      let formatted = text;
      try {
        formatted = JSON.stringify(JSON.parse(text), null, 2);
      } catch {
        // non-JSON response
      }
      setResult({
        status: resp.status,
        durationMs: Math.round(performance.now() - start),
        body: formatted,
      });
    } catch (err) {
      setResult({
        status: 0,
        durationMs: Math.round(performance.now() - start),
        body: err instanceof Error ? err.message : 'Request failed',
      });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-4">
      <h2 className="text-base font-semibold text-slate-900">Authenticated API Explorer</h2>

      <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={method}
            onChange={(e) => setMethod(e.target.value as 'GET' | 'POST' | 'PUT' | 'DELETE')}
            aria-label="HTTP Method"
            className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono font-semibold"
          >
            <option value="GET">GET</option>
            <option value="POST">POST</option>
            <option value="PUT">PUT</option>
            <option value="DELETE">DELETE</option>
          </select>

          <input
            type="text"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            aria-label="API Path"
            className="min-w-[260px] flex-1 rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-mono"
          />

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
            <input
              type="checkbox"
              checked={useSandbox}
              onChange={(e) => setUseSandbox(e.target.checked)}
              className="h-4 w-4 rounded border-slate-300"
            />
            Send X-MedAssist-Sandbox
          </label>

          <button
            type="button"
            onClick={() => void sendRequest()}
            disabled={loading}
            className="rounded-lg bg-slate-900 px-4 py-1.5 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {loading ? 'Sending...' : 'Send'}
          </button>
        </div>

        {method !== 'GET' && (
          <textarea
            value={bodyText}
            onChange={(e) => setBodyText(e.target.value)}
            rows={5}
            aria-label="JSON Request Body"
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
          />
        )}
      </div>

      {result && (
        <div className="rounded-xl border border-slate-200 bg-slate-950 p-4 text-slate-100">
          <div className="mb-2 flex items-center justify-between text-xs text-slate-400">
            <span>Status: HTTP {result.status}</span>
            <span>{result.durationMs} ms</span>
          </div>
          <pre className="max-h-96 overflow-auto font-mono text-xs whitespace-pre-wrap">{result.body}</pre>
        </div>
      )}
    </div>
  );
}
