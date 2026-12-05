import { useEffect, useState, type FormEvent } from 'react';
import { Navigate } from 'react-router-dom';
import { Lock } from 'lucide-react';
import { NotFoundPage } from '@/app/error/NotFoundPage';
import { useAuthStore } from '@/core/auth/auth.store';
import { consoleApi } from './console.api';
import { ConsoleLayout } from './ConsoleLayout';
import { useConsoleStore } from './console.store';

export function ConsoleGate() {
  const { user, isAuthenticated, isInitialized } = useAuthStore();
  const { unlocked, requiresPassword, requiresTotp, setSession } = useConsoleStore();

  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [totp, setTotp] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isInitialized || !isAuthenticated || user?.role !== 'admin') {
      setChecking(false);
      return;
    }
    setChecking(true);
    consoleApi
      .getSession()
      .then((res) => setSession(res))
      .catch(() => {
        // Keep locked state if probe fails
      })
      .finally(() => setChecking(false));
  }, [isInitialized, isAuthenticated, user?.role, setSession]);

  if (!isInitialized) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
        Verifying session...
      </div>
    );
  }

  if (!isAuthenticated || !user) {
    return <Navigate to="/login?redirect=/internal" replace />;
  }

  if (user.role !== 'admin') {
    return <NotFoundPage />;
  }

  if (checking) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-sm text-slate-300">
        Checking console unlock state...
      </div>
    );
  }

  if (unlocked) {
    return <ConsoleLayout />;
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await consoleApi.unlock(password, totp);
      setSession({
        unlocked: res.unlocked,
        env: res.env,
        expires_in: res.expires_in,
        requires_password: requiresPassword,
        requires_totp: requiresTotp,
      });
      setPassword('');
      setTotp('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unlock failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div dir="ltr" className="flex min-h-screen items-center justify-center bg-slate-950 px-4">
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="w-full max-w-md space-y-4 rounded-2xl border border-slate-800 bg-slate-900 p-6 text-slate-100 shadow-2xl"
      >
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-red-600/20 text-red-400">
            <Lock className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-base font-semibold">Internal Operations Console</h1>
            <p className="text-xs text-slate-400">Admin second-factor unlock required (30 min session)</p>
          </div>
        </div>

        {error && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/60 px-3 py-2 text-xs text-red-200">
            {error}
          </div>
        )}

        <div className="space-y-1.5">
          <label className="block text-xs font-medium text-slate-300" htmlFor="console-password">
            Console Password {!requiresPassword && '(optional in local mode)'}
          </label>
          <input
            id="console-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required={requiresPassword}
            autoComplete="current-password"
            className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-red-500 focus:outline-none"
          />
        </div>

        {requiresTotp && (
          <div className="space-y-1.5">
            <label className="block text-xs font-medium text-slate-300" htmlFor="console-totp">
              Authenticator TOTP (6 digits)
            </label>
            <input
              id="console-totp"
              type="text"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              value={totp}
              onChange={(e) => setTotp(e.target.value)}
              required
              placeholder="123456"
              className="w-full rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 font-mono text-sm tracking-widest text-white focus:border-red-500 focus:outline-none"
            />
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="w-full rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50"
        >
          {submitting ? 'Unlocking...' : 'Unlock Internal Console'}
        </button>
      </form>
    </div>
  );
}
