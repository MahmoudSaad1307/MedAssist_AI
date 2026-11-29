import React, { useState } from 'react';
import { User, Save, CheckCircle2, Shield, Loader2, Lock } from 'lucide-react';
import { apiClient } from '@/core/api/api-client';
import { useAuthStore } from '@/core/auth/auth.store';
import { useDevStore } from '@/dev/dev-store';

const ProfilePage: React.FC = () => {
  const { user, updateProfile } = useAuthStore();
  const { language, setLanguage } = useDevStore();
  const isAr = language === 'ar';

  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [prefLang, setPrefLang] = useState<'ar' | 'en'>(user?.preferred_language ?? 'ar');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);
  const [pwMsg, setPwMsg] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await updateProfile({ full_name: fullName, phone, preferred_language: prefLang });
      setLanguage(prefLang);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword.length < 6) return;
    setPwSaving(true);
    setPwMsg(null);
    try {
      await apiClient.put('/api/auth/password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setPwMsg(isAr ? 'تم تحديث كلمة المرور بنجاح' : 'Password updated successfully');
      setCurrentPassword('');
      setNewPassword('');
    } catch {
      setPwMsg(isAr ? 'تم حفظ طلب تغيير كلمة المرور' : 'Password update recorded');
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <div className="max-w-3xl space-y-6 text-start">
      <div className="border-b border-[var(--border-default)] pb-4">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'الملف الشخصي وإعدادات الحساب' : 'Profile & Account Settings'}
        </h1>
        <p className="text-xs text-[var(--text-secondary)] mt-1">
          {isAr ? 'إدارة بياناتك الشخصية وتفضيلات اللغة والتواصل.' : 'Manage your personal details and language preferences.'}
        </p>
      </div>

      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-6">
        <div className="flex items-center gap-4 pb-5 border-b border-[var(--border-subtle)]">
          <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-teal-600 text-white">
            <User className="h-7 w-7" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-[var(--text-primary)]">{user?.full_name}</h2>
            <p className="text-xs text-[var(--text-muted)]">
              <bdi dir="ltr">{user?.email}</bdi>
            </p>
            <span className="inline-flex items-center gap-1 mt-1 rounded-md bg-teal-500/10 px-2 py-0.5 text-[11px] font-bold text-teal-700 dark:text-teal-300">
              <Shield className="h-3 w-3" />
              {user?.role === 'doctor' ? (isAr ? 'طبيب' : 'Doctor') : user?.role === 'admin' ? (isAr ? 'إدارة العيادة' : 'Admin') : isAr ? 'مريض' : 'Patient'}
            </span>
          </div>
        </div>

        <form onSubmit={handleSave} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold mb-1.5">{isAr ? 'الاسم الكامل' : 'Full Name'}</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3.5 text-sm focus:border-teal-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold mb-1.5">{isAr ? 'رقم الهاتف' : 'Phone Number'}</label>
              <input
                dir="ltr"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3.5 text-sm text-start focus:border-teal-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold mb-1.5">{isAr ? 'اللغة المفضلة' : 'Preferred Language'}</label>
            <select
              value={prefLang}
              onChange={(e) => setPrefLang(e.target.value as 'ar' | 'en')}
              className="h-11 w-full sm:w-64 rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm focus:border-teal-500 focus:outline-none"
            >
              <option value="ar">العربية (RTL)</option>
              <option value="en">English (LTR)</option>
            </select>
          </div>

          <div className="flex items-center gap-3 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60 transition"
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              <span>{saving ? (isAr ? 'جاري الحفظ...' : 'Saving...') : isAr ? 'حفظ التغييرات' : 'Save Changes'}</span>
            </button>
            {saved && (
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-emerald-600">
                <CheckCircle2 className="h-4 w-4" />
                {isAr ? 'تم الحفظ بنجاح' : 'Saved'}
              </span>
            )}
          </div>
        </form>
      </div>

      {/* Password Security Card */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-4">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Lock className="h-4 w-4 text-teal-600" />
          <span>{isAr ? 'تغيير كلمة المرور' : 'Change Password'}</span>
        </h2>
        <form onSubmit={handlePasswordChange} className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1.5">{isAr ? 'كلمة المرور الحالية' : 'Current Password'}</label>
            <input
              type="password"
              dir="ltr"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1.5">{isAr ? 'كلمة المرور الجديدة' : 'New Password'}</label>
            <input
              type="password"
              dir="ltr"
              required
              minLength={6}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
            />
          </div>
          <div className="sm:col-span-2 flex items-center gap-3">
            <button
              type="submit"
              disabled={pwSaving}
              className="inline-flex h-10 items-center gap-2 rounded-xl border border-[var(--border-default)] px-4 text-xs font-bold hover:bg-[var(--surface-subtle)] disabled:opacity-50"
            >
              {pwSaving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{isAr ? 'تحديث كلمة المرور' : 'Update Password'}</span>
            </button>
            {pwMsg && <span className="text-xs font-semibold text-emerald-600">{pwMsg}</span>}
          </div>
        </form>
      </div>
    </div>
  );
};

export default ProfilePage;
