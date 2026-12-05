import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { UserPlus, AlertCircle } from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { usePreferencesStore } from '@/core/preferences/preferences.store';

const RegisterPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const { register } = useAuthStore();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [dob, setDob] = useState('1990-01-01');
  const [gender, setGender] = useState<'male' | 'female'>('male');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) {
      setError(isAr ? 'يجب أن تتكون كلمة المرور من ٨ أحرف على الأقل' : 'Password must be at least 8 characters');
      return;
    }
    setLoading(true);
    try {
      await register({
        full_name: fullName,
        email,
        phone,
        date_of_birth: dob,
        gender,
        password,
        preferred_language: isAr ? 'ar' : 'en',
      });
      navigate('/portal/patient', { replace: true });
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
          {isAr ? 'إنشاء حساب مريض جديد' : 'Create Patient Account'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'افتح ملفك الطبي بالعيادة لحجز المواعيد ومتابعة التحاليل والتذكيرات.'
            : 'Open your clinic profile to book visits, track labs, and receive reminders.'}
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 flex items-center gap-2 text-xs text-red-700 dark:text-red-300">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div>
          <label className="block text-xs font-semibold mb-1">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
          <input
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder={isAr ? 'مثال: سلمى أحمد محمد' : 'Salma Ahmed'}
            className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 text-sm focus:border-teal-500 focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'البريد الإلكتروني' : 'Email'}</label>
            <input
              type="email"
              dir="ltr"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="name@example.com"
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'رقم الهاتف' : 'Phone'}</label>
            <input
              dir="ltr"
              required
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+2010..."
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'تاريخ الميلاد' : 'Date of Birth'}</label>
            <input
              type="date"
              required
              value={dob}
              onChange={(e) => setDob(e.target.value)}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'النوع' : 'Gender'}</label>
            <select
              value={gender}
              onChange={(e) => setGender(e.target.value as 'male' | 'female')}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="male">{isAr ? 'ذكر' : 'Male'}</option>
              <option value="female">{isAr ? 'أنثى' : 'Female'}</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block text-xs font-semibold mb-1">{isAr ? 'كلمة المرور' : 'Password'}</label>
          <input
            type="password"
            dir="ltr"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="••••••••"
            className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60 transition"
        >
          <UserPlus className="h-4 w-4" />
          <span>{loading ? (isAr ? 'جاري التسجيل...' : 'Creating...') : isAr ? 'إنشاء الحساب' : 'Create Account'}</span>
        </button>
      </form>

      <p className="text-center text-xs text-[var(--text-secondary)]">
        {isAr ? 'لديك حساب بالفعل؟' : 'Already registered?'}{' '}
        <Link to="/login" className="font-bold text-teal-600 hover:underline">
          {isAr ? 'تسجيل الدخول' : 'Sign In'}
        </Link>
      </p>
    </div>
  );
};

export default RegisterPage;
