import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, CheckCircle2, AlertCircle, Loader2 } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { apiClient } from '@/core/api/api-client';
import { getErrorMessage } from '@/core/api/error-messages';

const ForgotPasswordPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      await apiClient.post('/api/auth/forgot-password', { email });
      setSent(true);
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
          {isAr ? 'استعادة كلمة المرور' : 'Reset Password'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'أدخل بريدك الإلكتروني وسنرسل لك تعليمات استعادة كلمة المرور.'
            : 'Enter your email and we will send password recovery instructions.'}
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      {sent ? (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-5 text-center space-y-3">
          <CheckCircle2 className="h-8 w-8 text-emerald-600 mx-auto" />
          <p className="text-sm font-bold">
            {isAr ? 'تم إرسال التعليمات إذا كان البريد مسجلاً' : 'Instructions sent if account exists'}
          </p>
          <Link to="/login" className="inline-block text-xs font-bold text-teal-600 hover:underline">
            {isAr ? 'العودة لتسجيل الدخول' : 'Back to Sign In'}
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="relative flex items-center">
            <Mail className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
            <input
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-10 pe-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60 transition"
          >
            {loading && <Loader2 className="h-4 w-4 animate-spin" />}
            <span>{isAr ? 'إرسال رمز الاستعادة' : 'Send Reset Link'}</span>
          </button>
        </form>
      )}
    </div>
  );
};

export default ForgotPasswordPage;
