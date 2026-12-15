import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { LogIn, Mail, Lock, AlertCircle, Eye, EyeOff, Loader2, KeyRound } from 'lucide-react';
import { useAuthStore, getPortalHomePath } from '@/core/auth/auth.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { usePreferencesStore } from '@/core/preferences/preferences.store';

interface DemoAccount {
  roleLabelEn: string;
  roleLabelAr: string;
  email: string;
  password: string;
}

const DEMO_ACCOUNTS: readonly DemoAccount[] = [
  {
    roleLabelEn: 'Patient',
    roleLabelAr: 'مريض',
    email: 'patient1@clinic.medassist.local',
    password: 'Clinic@2026',
  },
  {
    roleLabelEn: 'Doctor',
    roleLabelAr: 'طبيب',
    email: 'dr.tarek@clinic.medassist.local',
    password: 'Clinic@2026',
  },
  {
    roleLabelEn: 'Admin',
    roleLabelAr: 'إدارة',
    email: 'admin@yourclinic.com',
    password: 'MedAssist#2026',
  },
];

const LoginPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const login = useAuthStore((state) => state.login);
  const clearSignedOut = useAuthStore((state) => state.clearSignedOut);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const redirect = searchParams.get('redirect');

  // From here on, opening a protected page while signed out remembers it again, to return there after signing in.
  useEffect(() => {
    clearSignedOut();
  }, [clearSignedOut]);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  if (isAuthenticated && user) {
    return <Navigate to={redirect || getPortalHomePath(user.role)} replace />;
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const user = await login(email, password);
      navigate(redirect || getPortalHomePath(user.role), { replace: true });
    } catch (err) {
      setError(getErrorMessage(err));
    } finally {
      setLoading(false);
    }
  };

  const fillDemoAccount = (account: DemoAccount) => {
    setEmail(account.email);
    setPassword(account.password);
    setError(null);
  };

  return (
    <div className="space-y-6 text-start">
      <div className="space-y-2">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'تسجيل الدخول إلى عيادة ميدأسيست' : 'Sign In to MedAssist Clinic'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'ادخل ببريدك الإلكتروني للوصول إلى مواعيدك وسجلك الطبي أو لوحة الطبيب.'
            : 'Access your appointments, medical records, or clinician workspace.'}
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2.5 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="login-email" className="block text-xs font-semibold mb-1.5">
            {isAr ? 'البريد الإلكتروني' : 'Email Address'}
          </label>
          <div className="relative flex items-center">
            <Mail className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
            <input
              id="login-email"
              type="email"
              dir="ltr"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-10 pe-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label htmlFor="login-password" className="text-xs font-semibold">
              {isAr ? 'كلمة المرور' : 'Password'}
            </label>
            <Link to="/forgot-password" className="text-[11px] font-semibold text-teal-600 hover:underline">
              {isAr ? 'نسيت كلمة المرور؟' : 'Forgot password?'}
            </Link>
          </div>
          <div className="relative flex items-center">
            <Lock className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
            <input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              dir="ltr"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-10 pe-10 text-sm text-start focus:border-teal-500 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute end-3 text-[var(--text-muted)] hover:text-[var(--text-primary)]"
              aria-label={showPassword ? (isAr ? 'إخفاء كلمة المرور' : 'Hide password') : isAr ? 'إظهار كلمة المرور' : 'Show password'}
            >
              {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
            </button>
          </div>
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60 active:scale-[0.99] transition focus-ring"
        >
          {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <LogIn className="h-4 w-4" />}
          <span>{loading ? (isAr ? 'جاري الدخول...' : 'Signing in...') : isAr ? 'تسجيل الدخول' : 'Sign In'}</span>
        </button>
      </form>

      <div className="text-center text-xs text-[var(--text-secondary)]">
        {isAr ? 'ليس لديك حساب؟' : "Don't have an account?"}{' '}
        <Link to="/register" className="font-bold text-teal-700 dark:text-teal-400 hover:underline">
          {isAr ? 'إنشاء حساب مريض جديد' : 'Create Patient Account'}
        </Link>
      </div>

      <section
        aria-label={isAr ? 'حسابات العرض التجريبية' : 'Demo Test Accounts'}
        className="rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)]/70 p-3.5 space-y-2.5"
      >
        <div className="flex items-center gap-1.5 text-xs font-bold text-[var(--text-primary)]">
          <KeyRound className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
          <span>{isAr ? 'حسابات تجريبية للاختبار' : 'Demo Test Accounts'}</span>
        </div>
        <div className="space-y-2">
          {DEMO_ACCOUNTS.map((account) => {
            const roleLabel = isAr ? account.roleLabelAr : account.roleLabelEn;
            return (
              <div
                key={account.email}
                className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 py-2"
              >
                <div className="min-w-0 space-y-0.5 text-[11px]">
                  <span className="inline-block rounded bg-teal-500/15 px-1.5 py-0.5 text-[10px] font-bold text-teal-700 dark:text-teal-300">
                    {roleLabel}
                  </span>
                  <div dir="ltr" className="font-mono text-[var(--text-primary)] truncate">
                    {account.email}
                  </div>
                  <div dir="ltr" className="font-mono text-[var(--text-muted)]">
                    {isAr ? 'كلمة المرور:' : 'Password:'} {account.password}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => fillDemoAccount(account)}
                  className="shrink-0 rounded-lg border border-teal-600/30 bg-teal-500/10 px-2.5 py-1.5 text-[11px] font-bold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition focus-ring"
                >
                  {isAr ? 'تعبئة' : 'Use'}
                </button>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export default LoginPage;
