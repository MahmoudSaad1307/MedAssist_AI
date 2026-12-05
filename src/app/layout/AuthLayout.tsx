import React from 'react';
import { Link, Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Activity, ShieldCheck, ArrowRight, Globe } from 'lucide-react';
import { usePreferencesStore, type AppLanguage } from '@/core/preferences/preferences.store';

export const AuthLayout: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const { language, setLanguage } = usePreferencesStore();
  const isAr = language === 'ar';

  const handleLanguageToggle = () => {
    const nextLang: AppLanguage = language === 'en' ? 'ar' : 'en';
    setLanguage(nextLang);
    i18n.changeLanguage(nextLang);
  };

  return (
    <div className="min-h-screen grid lg:grid-cols-2 bg-[var(--surface-page)] text-[var(--text-primary)]">
      {/* Form Side */}
      <div className="flex flex-col justify-between p-6 sm:p-10 lg:p-14">
        <div className="flex items-center justify-between">
          <Link to="/" className="inline-flex items-center gap-2 text-xs font-semibold text-[var(--text-secondary)] hover:text-teal-600 focus-ring rounded-lg px-2 py-1">
            <ArrowRight className="h-4 w-4 ltr:rotate-180" />
            <span>{isAr ? 'العودة لموقع العيادة' : 'Back to Clinic'}</span>
          </Link>

          <button
            type="button"
            onClick={handleLanguageToggle}
            className="flex h-8 items-center gap-1.5 rounded-lg border border-[var(--border-default)] px-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]"
          >
            <Globe className="h-3.5 w-3.5 text-teal-600" />
            <span>{language === 'en' ? 'عربي' : 'EN'}</span>
          </button>
        </div>

        <div className="mx-auto w-full max-w-md py-8">
          <Outlet />
        </div>

        <p className="text-center text-[11px] text-[var(--text-muted)]">
          {isAr
            ? 'بياناتك الصحية محمية ومشفرة ولا تُستخدم خارج إطار الرعاية الطبية.'
            : 'Your health records are protected and never shared with external services.'}
        </p>
      </div>

      {/* Clinical Welcome Side */}
      <div className="hidden lg:flex flex-col justify-between bg-gradient-to-br from-teal-700 via-teal-800 to-emerald-900 p-14 text-white">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-white/15 backdrop-blur-xs">
            <Activity className="h-6 w-6 text-white" />
          </div>
          <div>
            <h2 className="text-lg font-extrabold">{t('appName')}</h2>
            <p className="text-xs text-teal-100">{t('appTagline')}</p>
          </div>
        </div>

        <div className="space-y-6 max-w-md">
          {/* A slogan, not a heading: the page beside it (sign in, register) has the one main heading. */}
          <p className="text-3xl font-extrabold leading-snug">
            {isAr
              ? 'رعاية طبية دقيقة، متابعة مستمرة، وسجلك الصحي بين يديك بأمان.'
              : 'Precision clinical care, continuous follow-up, and your health record in safe hands.'}
          </p>
          <div className="space-y-3 text-sm text-teal-50">
            <div className="flex items-start gap-3 rounded-xl bg-white/10 p-3.5">
              <ShieldCheck className="h-5 w-5 text-emerald-300 shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {isAr
                  ? 'كل ملخص طبي أو نتيجة تحليل أو نصيحة تثقيفية تمر بمراجعة واعتماد الطبيب المختص قبل ظهورها للمريض.'
                  : 'Every clinical summary, lab explanation, and educational article is doctor-verified before reaching the patient.'}
              </p>
            </div>
          </div>
        </div>

        <div className="text-xs text-teal-200">
          {isAr ? 'القاهرة • الجيزة • الإسكندرية' : 'Cairo • Giza • Alexandria'}
        </div>
      </div>
    </div>
  );
};
