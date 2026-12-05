import React, { useState } from 'react';
import { Link, NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Activity,
  Menu,
  X,
  Search,
  Globe,
  Sun,
  Moon,
  Phone,
  MapPin,
  Clock,
  ShieldCheck,
  LayoutDashboard,
  LogIn,
} from 'lucide-react';
import { usePreferencesStore, type AppLanguage, type AppTheme } from '@/core/preferences/preferences.store';
import { useAuthStore, getPortalHomePath } from '@/core/auth/auth.store';
import { SkipToContent } from './SkipToContent';
import { RouteProgressBar } from '@/shared/ui/RouteProgressBar';
import { PageTransition } from '@/shared/ui/PageTransition';

export const PublicLayout: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const { language, setLanguage, theme, setTheme } = usePreferencesStore();
  const { isAuthenticated, user } = useAuthStore();
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchText, setSearchText] = useState('');
  const navigate = useNavigate();

  const isAr = language === 'ar';

  const handleLanguageToggle = () => {
    const nextLang: AppLanguage = language === 'en' ? 'ar' : 'en';
    setLanguage(nextLang);
    i18n.changeLanguage(nextLang);
  };

  const handleThemeToggle = () => {
    const nextTheme: AppTheme = theme === 'dark' ? 'light' : 'dark';
    setTheme(nextTheme);
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (searchText.trim()) {
      navigate(`/search?q=${encodeURIComponent(searchText.trim())}`);
      setMobileOpen(false);
    } else {
      navigate('/search');
    }
  };

  const navItems = [
    { to: '/', label: t('nav.home'), end: true },
    { to: '/specialties', label: t('nav.specialties') },
    { to: '/doctors', label: t('nav.doctors') },
    { to: '/education', label: t('nav.education') },
    { to: '/contact', label: t('nav.contact') },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-page)] text-[var(--text-primary)]">
      <RouteProgressBar />
      <SkipToContent />

      {/* Top Emergency & Hours Strip */}
      <div className="bg-teal-700 dark:bg-teal-950 text-white text-xs py-2 px-4">
        <div className="mx-auto max-w-[var(--content-max-width)] flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-4 flex-wrap">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="h-3.5 w-3.5 text-teal-200" />
              <span className="font-medium">
                {isAr ? 'الخط الساخن للعيادة:' : 'Clinic Hotline:'}{' '}
                <bdi dir="ltr" className="font-mono font-bold">
                  16500
                </bdi>
              </span>
            </span>
            <span className="hidden sm:inline-flex items-center gap-1.5 text-teal-100">
              <Clock className="h-3.5 w-3.5" />
              <span>{isAr ? 'السبت – الخميس: ٩ صباحاً – ١٠ مساءً' : 'Sat – Thu: 9 AM – 10 PM'}</span>
            </span>
          </div>
          <span className="text-[11px] text-teal-100">
            {isAr
              ? 'للحالات الطارئة الحرجة اتصل بالإسعاف 123 أو توجه لأقرب طوارئ'
              : 'For life-threatening emergencies call 123 or visit the nearest ER'}
          </span>
        </div>
      </div>

      {/* Main Public Header */}
      <header className="sticky top-0 z-30 border-b border-[var(--border-default)] bg-[var(--surface-card)]/95 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-[var(--content-max-width)] items-center justify-between gap-4 px-4 sm:px-6">
          {/* Brand */}
          <Link to="/" className="flex items-center gap-2.5 focus-ring rounded-lg p-1 no-underline text-inherit">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 text-white shadow-sm">
              <Activity className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-base font-extrabold tracking-tight text-[var(--text-primary)] leading-tight">
                {t('appName')}
              </span>
              <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                {t('appTagline')}
              </span>
            </div>
          </Link>

          {/* Desktop Navigation */}
          <nav className="hidden lg:flex items-center gap-1" aria-label={isAr ? 'التنقل الرئيسي' : 'Main Navigation'}>
            {navItems.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-2 text-sm font-semibold transition focus-ring ${
                    isActive
                      ? 'bg-teal-500/12 text-teal-700 dark:text-teal-300'
                      : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>

          {/* Actions: Search, Language, Theme, Auth */}
          <div className="flex items-center gap-2">
            <form onSubmit={handleSearchSubmit} className="hidden md:flex items-center relative">
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isAr ? 'ابحث عن طبيب أو تخصص...' : 'Search doctors or specialties...'}
                className="h-9 w-48 lg:w-56 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] ps-9 pe-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-teal-500 focus:outline-none"
                aria-label={t('nav.search')}
              />
              <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute start-3 pointer-events-none" />
            </form>

            <button
              type="button"
              onClick={handleLanguageToggle}
              className="flex h-9 items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
              aria-label={isAr ? 'Switch to English' : 'التبديل للعربية'}
            >
              <Globe className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <span>{language === 'en' ? 'عربي' : 'EN'}</span>
            </button>

            <button
              type="button"
              onClick={handleThemeToggle}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
              aria-label={isAr ? 'تبديل المظهر' : 'Toggle theme'}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4 text-amber-400" /> : <Moon className="h-4 w-4 text-teal-600" />}
            </button>

            {isAuthenticated && user ? (
              <Link
                to={getPortalHomePath(user.role)}
                className="hidden sm:inline-flex h-9 items-center gap-2 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
              >
                <LayoutDashboard className="h-3.5 w-3.5" />
                <span>{isAr ? 'بوابتي الطبية' : 'My Portal'}</span>
              </Link>
            ) : (
              <div className="hidden sm:flex items-center gap-2">
                <Link
                  to="/login"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[var(--border-default)] px-3 text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] focus-ring transition"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  <span>{t('nav.login')}</span>
                </Link>
                <Link
                  to="/doctors"
                  className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
                >
                  <span>{isAr ? 'احجز موعدك' : 'Book Now'}</span>
                </Link>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpen(!mobileOpen)}
              className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
              aria-label={mobileOpen ? t('a11y.closeMenu') : t('a11y.openMenu')}
            >
              {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Nav */}
        {mobileOpen && (
          <div className="lg:hidden border-t border-[var(--border-default)] bg-[var(--surface-card)] px-4 py-4 space-y-3">
            <form onSubmit={handleSearchSubmit} className="relative">
              <input
                type="search"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder={isAr ? 'ابحث عن طبيب أو تخصص...' : 'Search doctors or specialties...'}
                className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] ps-9 pe-3 text-sm"
              />
              <Search className="h-4 w-4 text-[var(--text-muted)] absolute start-3 top-3" />
            </form>
            <nav className="flex flex-col gap-1">
              {navItems.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  end={item.end}
                  onClick={() => setMobileOpen(false)}
                  className={({ isActive }) =>
                    `rounded-lg px-3 py-2.5 text-sm font-semibold ${
                      isActive ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300' : 'text-[var(--text-secondary)]'
                    }`
                  }
                >
                  {item.label}
                </NavLink>
              ))}
            </nav>
            <div className="pt-2 border-t border-[var(--border-default)] flex gap-2">
              {isAuthenticated && user ? (
                <Link
                  to={getPortalHomePath(user.role)}
                  onClick={() => setMobileOpen(false)}
                  className="flex-1 text-center rounded-xl bg-teal-600 py-2.5 text-xs font-bold text-white"
                >
                  {isAr ? 'الدخول إلى بوابتي' : 'Open My Portal'}
                </Link>
              ) : (
                <>
                  <Link
                    to="/login"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 text-center rounded-xl border border-[var(--border-default)] py-2.5 text-xs font-semibold"
                  >
                    {t('nav.login')}
                  </Link>
                  <Link
                    to="/register"
                    onClick={() => setMobileOpen(false)}
                    className="flex-1 text-center rounded-xl bg-teal-600 py-2.5 text-xs font-bold text-white"
                  >
                    {t('nav.register')}
                  </Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      {/* Main Content */}
      <main id="main-content" tabIndex={-1} className="flex-1 outline-none">
        <PageTransition>
          <Outlet />
        </PageTransition>
      </main>

      {/* Clinic Footer */}
      <footer className="border-t border-[var(--border-default)] bg-[var(--surface-card)] mt-16">
        <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 grid grid-cols-1 md:grid-cols-3 gap-8 text-start">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-white">
                <Activity className="h-4 w-4" />
              </div>
              <span className="font-bold text-base">{t('appName')}</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              {isAr
                ? 'منصة عيادة طبية متكاملة تجمع بين نخبة الأطباء الاستشاريين وأدوات المساعدة الذكية الموثقة، مع بقاء القرار الطبي الكامل بيد الطبيب المعالج.'
                : 'An integrated specialty clinic combining senior consultants with doctor-supervised clinical assistance tools.'}
            </p>
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-teal-500/10 px-2.5 py-1.5 text-[11px] font-medium text-teal-800 dark:text-teal-300">
              <ShieldCheck className="h-4 w-4 shrink-0" />
              <span>{isAr ? 'مراجعة طبية بشرية إلزامية • خصوصية محلية' : 'Mandatory Doctor Review • Local Privacy'}</span>
            </div>
          </div>

          <div className="space-y-2.5 text-xs">
            <h3 className="font-bold text-sm text-[var(--text-primary)]">{isAr ? 'روابط سريعة' : 'Quick Links'}</h3>
            <ul className="space-y-1.5 text-[var(--text-secondary)]">
              <li><Link to="/doctors" className="hover:text-teal-600">{t('nav.doctors')}</Link></li>
              <li><Link to="/specialties" className="hover:text-teal-600">{t('nav.specialties')}</Link></li>
              <li><Link to="/education" className="hover:text-teal-600">{t('nav.education')}</Link></li>
              <li><Link to="/contact" className="hover:text-teal-600">{t('nav.contact')}</Link></li>
              <li><Link to="/login" className="hover:text-teal-600">{t('nav.login')}</Link></li>
            </ul>
          </div>

          <div className="space-y-2.5 text-xs text-[var(--text-secondary)]">
            <h3 className="font-bold text-sm text-[var(--text-primary)]">{isAr ? 'الفروع الرئيسية' : 'Main Branches'}</h3>
            <p className="flex items-start gap-2">
              <MapPin className="h-4 w-4 text-teal-600 shrink-0 mt-0.5" />
              <span>{isAr ? 'القاهرة (مدينة نصر) • الجيزة (المهندسين) • الإسكندرية (سموحة)' : 'Cairo (Nasr City) • Giza (Mohandessin) • Alexandria (Smouha)'}</span>
            </p>
            <p className="flex items-center gap-2">
              <Phone className="h-4 w-4 text-teal-600 shrink-0" />
              <bdi dir="ltr" className="font-mono">+20 2 2400 1100</bdi>
            </p>
          </div>
        </div>
        <div className="border-t border-[var(--border-subtle)] py-4 text-center text-[11px] text-[var(--text-secondary)]">
          © {new Date().getFullYear()} {t('appName')} — {isAr ? 'جميع الحقوق محفوظة' : 'All Rights Reserved'}
        </div>
      </footer>
    </div>
  );
};
