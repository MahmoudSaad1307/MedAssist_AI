import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { Mail, CheckCircle2 } from 'lucide-react';
import { useDevStore } from '@/dev/dev-store';
import { apiClient } from '@/core/api/api-client';

const ForgotPasswordPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiClient.post('/api/auth/forgot-password', { email });
    } catch {
      // generic success even offline
    }
    setSent(true);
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
            className="h-11 w-full rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 transition"
          >
            {isAr ? 'إرسال رمز الاستعادة' : 'Send Reset Link'}
          </button>
        </form>
      )}
    </div>
  );
};

export default ForgotPasswordPage;
