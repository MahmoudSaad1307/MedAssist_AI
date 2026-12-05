import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import {
  Activity,
  Menu,
  Sun,
  Moon,
  Laptop,
  Globe,
  Search,
  Bell,
  User,
  LogOut,
  ExternalLink,
} from 'lucide-react';
import { usePreferencesStore, type AppTheme, type AppLanguage } from '@/core/preferences/preferences.store';
import { useAuthStore, getPortalHomePath } from '@/core/auth/auth.store';

interface TopBarProps {
  onToggleMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onToggleMobileMenu }) => {
  const { t, i18n } = useTranslation('common');
  const { language, setLanguage, theme, setTheme } = usePreferencesStore();
  const { user, isAuthenticated, logout } = useAuthStore();
  const [searchText, setSearchText] = useState('');
  const [notifOpen, setNotifOpen] = useState(false);
  const navigate = useNavigate();

  const isAr = language === 'ar';

  const handleLanguageToggle = () => {
    const nextLang: AppLanguage = language === 'en' ? 'ar' : 'en';
    setLanguage(nextLang);
    i18n.changeLanguage(nextLang);
  };

  const handleNextTheme = () => {
    const themes: AppTheme[] = ['light', 'dark', 'system'];
    const currentIndex = themes.indexOf(theme);
    const nextTheme = themes[(currentIndex + 1) % themes.length]!;
    setTheme(nextTheme);
  };

  const handleSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(searchText.trim() ? `/search?q=${encodeURIComponent(searchText.trim())}` : '/search');
  };

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const roleLabel = user ? t(`roles.${user.role}`) : t('roles.patient');

  return (
    <header className="sticky top-0 z-30 h-[var(--topbar-height)] border-b border-[var(--border-default)] bg-[var(--surface-card)]/95 backdrop-blur-md transition-colors">
      <div className="mx-auto flex h-full max-w-[var(--content-max-width)] items-center justify-between gap-3 px-4 sm:px-6">
        {/* Start: Mobile menu + Brand */}
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="md:hidden flex h-10 w-10 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring"
            aria-label={t('a11y.openMenu')}
          >
            <Menu className="h-5 w-5" />
          </button>

          <Link
            to={isAuthenticated && user ? getPortalHomePath(user.role) : '/'}
            className="flex items-center gap-2.5 rounded-lg py-1 px-1.5 focus-ring text-inherit no-underline"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-teal-600 to-emerald-500 text-white shadow-sm">
              <Activity className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-sm sm:text-base font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                {t('appName')}
              </span>
              <span className="hidden sm:inline text-[10px] text-[var(--text-muted)] font-medium leading-none">
                {t('appTagline')}
              </span>
            </div>
          </Link>
        </div>

        {/* Center: Global Search */}
        <form onSubmit={handleSearch} className="hidden lg:flex items-center relative flex-1 max-w-sm">
          <input
            type="search"
            value={searchText}
            onChange={(e) => setSearchText(e.target.value)}
            placeholder={isAr ? 'ابحث عن طبيب، تخصص، أو مريض...' : 'Search doctors, specialties, patients...'}
            className="h-9 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] ps-9 pe-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-teal-500 focus:outline-none"
            aria-label={t('nav.search')}
          />
          <Search className="h-3.5 w-3.5 text-[var(--text-muted)] absolute start-3 pointer-events-none" />
        </form>

        {/* End: Public Site Link, Notifications, Language, Theme, User Menu */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          <Link
            to="/"
            className="hidden xl:inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            <span>{isAr ? 'موقع العيادة' : 'Clinic Home'}</span>
          </Link>

          {/* Privacy-safe Notifications Bell */}
          <div className="relative">
            <button
              type="button"
              onClick={() => setNotifOpen((prev) => !prev)}
              className="touch-target relative flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
              aria-label={isAr ? 'الإشعارات' : 'Notifications'}
            >
              <Bell className="h-4 w-4" />
              <span className="absolute top-1.5 end-1.5 h-2 w-2 rounded-full bg-teal-500" />
            </button>

            {notifOpen && (
              <div className="absolute end-0 mt-2 w-72 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-3 shadow-lg z-50 text-start">
                <p className="text-xs font-bold text-[var(--text-primary)] pb-2 border-b border-[var(--border-subtle)]">
                  {isAr ? 'تنبيهات العيادة' : 'Clinic Notifications'}
                </p>
                <div className="py-2 space-y-2 text-xs text-[var(--text-secondary)]">
                  <div className="rounded-lg bg-[var(--surface-subtle)] p-2.5">
                    {isAr
                      ? 'لديك تذكير جديد من عيادة ميدأسيست. اضغط لعرض التفاصيل بأمان.'
                      : 'You have a new reminder from MedAssist Clinic. Open to view safely.'}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Language Toggle */}
          <button
            type="button"
            onClick={handleLanguageToggle}
            className="touch-target flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-2.5 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring transition"
            aria-label={isAr ? 'Switch to English' : 'التبديل للعربية'}
          >
            <Globe className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>{language === 'en' ? 'عربي' : 'EN'}</span>
          </button>

          {/* Theme Toggle */}
          <button
            type="button"
            onClick={handleNextTheme}
            className="touch-target flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring transition"
            aria-label={`Theme: ${theme}`}
          >
            {theme === 'light' && <Sun className="h-4 w-4 text-amber-500" />}
            {theme === 'dark' && <Moon className="h-4 w-4 text-teal-400" />}
            {theme === 'system' && <Laptop className="h-4 w-4 text-[var(--text-muted)]" />}
          </button>

          {/* Authenticated User Badge + Profile + Logout */}
          {isAuthenticated && user ? (
            <div className="flex items-center gap-1.5 ps-1">
              <Link
                to="/profile"
                className="flex items-center gap-2 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1.5 text-xs hover:border-teal-500/50 transition focus-ring"
              >
                <div className="flex h-6 w-6 items-center justify-center rounded-full bg-teal-600 text-white text-[11px] font-bold">
                  <User className="h-3.5 w-3.5" />
                </div>
                <div className="hidden sm:flex flex-col text-start">
                  <span className="font-bold text-[var(--text-primary)] leading-none max-w-[120px] truncate">
                    {user.full_name}
                  </span>
                  <span className="text-[10px] text-teal-700 dark:text-teal-300 font-semibold leading-tight">
                    {roleLabel}
                  </span>
                </div>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className="touch-target flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] text-[var(--text-secondary)] hover:bg-red-500/10 hover:text-red-600 focus-ring transition"
                aria-label={t('nav.logout')}
                title={t('nav.logout')}
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <Link
              to="/login"
              className="rounded-xl bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-500"
            >
              {t('nav.login')}
            </Link>
          )}
        </div>
      </div>
    </header>
  );
};
