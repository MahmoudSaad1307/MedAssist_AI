import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { queryClient } from '@/app/query-client';
import { useAuthStore } from '@/core/auth/auth.store';
import type { UserRole } from '@/core/auth/types';
import { consoleApi, type SandboxPersonaInfo } from '../console.api';
import { useConsoleStore } from '../console.store';

export function SandboxTab() {
  const navigate = useNavigate();
  const { sandbox, sandboxPersonaRole, setSandbox, setSandboxPersona, clearSandbox } = useConsoleStore();
  const [personas, setPersonas] = useState<SandboxPersonaInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [output, setOutput] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    consoleApi
      .getConfig()
      .then((res) => setPersonas(res.sandbox_personas ?? []))
      .catch(() => {
        // Ignore if transient; buttons still function
      });
  }, []);

  const defaultPatientId = personas.find((p) => p.role === 'patient')?.patient_id ?? undefined;
  const defaultDoctorId = personas.find((p) => p.role === 'doctor')?.doctor_id ?? undefined;

  const runAction = async (label: string, fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    setOutput(null);
    try {
      const res = await fn();
      setOutput(`${label}: ${JSON.stringify(res, null, 2)}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : `${label} failed`);
    } finally {
      setBusy(false);
    }
  };

  const handlePersonaSwitch = async (role: UserRole) => {
    setBusy(true);
    setError(null);
    try {
      const res = await consoleApi.issueSandboxPersona(role);
      setSandboxPersona(role, res.access_token);
      useAuthStore.setState({ user: res.user, isAuthenticated: true, isInitialized: true });
      await queryClient.invalidateQueries();
      setOutput(`Switched UI session to SANDBOX ${role.toUpperCase()} (${res.user.full_name}). Open app views safely.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Persona switch failed');
    } finally {
      setBusy(false);
    }
  };

  const handleExitSandbox = async () => {
    clearSandbox();
    await useAuthStore.getState().initializeAuth();
    await queryClient.invalidateQueries();
    setOutput('Exited sandbox mode and restored real admin session.');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
        <div>
          <h2 className="text-base font-semibold text-amber-950">Isolated Sandbox Mode (`sandbox` schema)</h2>
          <p className="text-xs text-amber-800">
            Routes API calls to the isolated Postgres `sandbox` schema using `X-MedAssist-Sandbox: 1`. Production data is untouched.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setSandbox(!sandbox)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${
              sandbox ? 'bg-amber-700 text-white' : 'border border-amber-600 bg-white text-amber-900'
            }`}
          >
            {sandbox ? 'Sandbox Header: ON' : 'Sandbox Header: OFF'}
          </button>
          {sandbox && (
            <button
              type="button"
              onClick={() => void handleExitSandbox()}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700"
            >
              Exit Sandbox & Restore Admin
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">1. Sandbox Persona Preview</h3>
          <p className="text-xs text-slate-500">
            Active persona: <span className="font-mono font-semibold">{sandboxPersonaRole ?? 'none (admin)'}</span>
          </p>
          <div className="flex flex-wrap gap-2">
            {(['patient', 'doctor', 'admin'] as const).map((role) => (
              <button
                key={role}
                type="button"
                disabled={busy}
                onClick={() => void handlePersonaSwitch(role)}
                className="rounded-lg border border-slate-300 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-100"
              >
                Act as Sandbox {role}
              </button>
            ))}
          </div>
          {sandboxPersonaRole && (
            <button
              type="button"
              onClick={() =>
                navigate(
                  sandboxPersonaRole === 'patient'
                    ? '/portal/patient'
                    : sandboxPersonaRole === 'doctor'
                      ? '/portal/doctor'
                      : '/portal/admin'
                )
              }
              className="mt-2 inline-flex rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-medium text-white"
            >
              Open {sandboxPersonaRole} Dashboard in Sandbox
            </button>
          )}
        </div>

        <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h3 className="text-sm font-semibold text-slate-900">2. Sandbox Data & Workflow Triggers</h3>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction('Reset Sandbox Schema', () => consoleApi.resetSandbox())}
              className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-700"
            >
              Reset Sandbox DB
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction('End Visit Trigger', () =>
                  consoleApi.triggerEndVisit({ patient_id: defaultPatientId, doctor_id: defaultDoctorId })
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Trigger End-Visit Review
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction('Fire Reminder', () =>
                  consoleApi.triggerFireReminder({ patient_id: defaultPatientId, priority: 'elevated' })
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Fire Reminder Alert
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                void runAction('Generate Briefing', () =>
                  consoleApi.triggerBriefing({ doctor_id: defaultDoctorId, language: 'ar' })
                )
              }
              className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Generate Doctor Briefing
            </button>
          </div>
        </div>
      </div>

      {output && (
        <pre className="max-h-72 overflow-auto rounded-xl bg-slate-950 p-4 font-mono text-xs text-emerald-300 whitespace-pre-wrap">
          {output}
        </pre>
      )}
    </div>
  );
}
