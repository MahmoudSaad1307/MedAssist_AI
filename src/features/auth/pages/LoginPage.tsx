import React, { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { LogIn, Mail, Lock, AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { useAuthStore, getPortalHomePath } from '@/core/auth/auth.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { usePreferencesStore } from '@/core/preferences/preferences.store';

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
    </div>
  );
};

export default LoginPage;
