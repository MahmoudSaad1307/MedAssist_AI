import { useEffect, useState } from 'react';
import { consoleApi, type InternalFlags } from '../console.api';

export function FlagsTab() {
  const [flags, setFlags] = useState<InternalFlags | null>(null);
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consoleApi
      .getFlags()
      .then((res) => setFlags(res.flags))
      .catch((err) => setError(err instanceof Error ? err.message : 'Failed to load feature flags'));
  }, []);

  const handleSave = async () => {
    if (!flags) return;
    setSaving(true);
    setError(null);
    setStatusMsg(null);
    try {
      const res = await consoleApi.updateFlags(flags);
      setFlags(res.flags);
      setStatusMsg('Feature flags updated and audited.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save flags');
    } finally {
      setSaving(false);
    }
  };

  if (!flags && !error) {
    return <div className="text-sm text-slate-500">Loading feature flags...</div>;
  }

  return (
    <div className="max-w-xl space-y-4">
      <h2 className="text-base font-semibold text-slate-900">Runtime Feature Flags</h2>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}
      {statusMsg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
          {statusMsg}
        </div>
      )}

      {flags && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <label className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">Enable Text-to-Speech (TTS)</span>
            <input
              type="checkbox"
              checked={flags.tts_enabled}
              onChange={(e) => setFlags({ ...flags, tts_enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
          </label>

          <label className="flex items-center justify-between">
            <span className="text-sm font-medium text-slate-700">Enable Document Uploads</span>
            <input
              type="checkbox"
              checked={flags.uploads_enabled}
              onChange={(e) => setFlags({ ...flags, uploads_enabled: e.target.checked })}
              className="h-4 w-4 rounded border-slate-300"
            />
          </label>

          <div className="space-y-1">
            <label className="block text-sm font-medium text-slate-700" htmlFor="flag-ai-provider">
              AI Provider Override
            </label>
            <select
              id="flag-ai-provider"
              value={flags.ai_provider}
              onChange={(e) => setFlags({ ...flags, ai_provider: e.target.value })}
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            >
              <option value="auto">auto</option>
              <option value="groq">groq</option>
              <option value="local">local</option>
            </select>
          </div>

          <div className="space-y-1">
            <label className="block text-sm font-medium text-slate-700" htmlFor="flag-banner">
              Maintenance Banner
            </label>
            <input
              id="flag-banner"
              type="text"
              value={flags.maintenance_banner}
              onChange={(e) => setFlags({ ...flags, maintenance_banner: e.target.value })}
              placeholder="Optional announcement banner text"
              className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save Flags'}
          </button>
        </div>
      )}
    </div>
  );
}
