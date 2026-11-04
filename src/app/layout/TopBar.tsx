import React from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore, type AppTheme, type AppLanguage } from '@/dev/dev-store';
import type { UserRole } from '@/core/auth/auth-stub';
import { STUB_PROFILES } from '@/core/auth/auth-stub';
import {
  Activity,
  Menu,
  Sun,
  Moon,
  Laptop,
  Globe,
  UserCheck,
} from 'lucide-react';
import { Link } from 'react-router-dom';

interface TopBarProps {
  onToggleMobileMenu: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({ onToggleMobileMenu }) => {
  const { t, i18n } = useTranslation('common');
  const { role, setRole, language, setLanguage, theme, setTheme } = useDevStore();
  const currentProfile = STUB_PROFILES[role];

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

  return (
    <header className="sticky top-0 z-30 h-[var(--topbar-height)] border-b border-[var(--border-default)] bg-[var(--surface-card)]/90 backdrop-blur-md transition-colors">
      <div className="mx-auto flex h-full max-w-[var(--content-max-width)] items-center justify-between px-4 sm:px-6">
        {/* Left: Mobile hamburger + App Brand */}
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
            to="/"
            className="flex items-center gap-2.5 rounded-lg py-1 px-1.5 focus-ring text-inherit no-underline"
          >
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-tr from-teal-600 to-teal-400 text-white shadow-sm">
              <Activity className="h-5 w-5" />
            </div>
            <div className="flex flex-col">
              <span className="text-base font-bold tracking-tight text-[var(--text-primary)] leading-tight">
                {t('appName')}
              </span>
              <span className="hidden sm:inline text-[10px] text-[var(--text-muted)] font-medium leading-none">
                {t('appTagline')}
              </span>
            </div>
          </Link>
        </div>

        {/* Right: Role switcher, Language switcher, Theme switcher */}
        <div className="flex items-center gap-1.5 sm:gap-2">
          {/* Role Switcher Pill */}
          <div className="relative flex items-center">
            <label htmlFor="topbar-role-select" className="sr-only">
              {t('topbar.switchRole')}
            </label>
            <div className="flex items-center gap-1.5 rounded-full border border-[var(--border-default)] bg-[var(--surface-subtle)] px-2.5 py-1 text-xs">
              <UserCheck className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
              <select
                id="topbar-role-select"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="bg-transparent text-xs font-semibold text-[var(--text-primary)] focus:outline-none cursor-pointer"
              >
                <option value="patient" className="text-black dark:text-white dark:bg-neutral-900">
                  {t('roles.patient')} ({currentProfile.role === 'patient' ? currentProfile.name.split(' ')[0] : 'pat_001'})
                </option>
                <option value="doctor" className="text-black dark:text-white dark:bg-neutral-900">
                  {t('roles.doctor')} ({currentProfile.role === 'doctor' ? currentProfile.name.split(' ')[0] : 'doc_003'})
                </option>
                <option value="admin" className="text-black dark:text-white dark:bg-neutral-900">
                  {t('roles.admin')}
                </option>
              </select>
            </div>
          </div>

          {/* Language Toggle (EN / عربي) */}
          <button
            type="button"
            onClick={handleLanguageToggle}
            className="touch-target flex items-center gap-1.5 rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring transition"
            aria-label={`Switch to ${language === 'en' ? 'Arabic' : 'English'}`}
            title={`Switch to ${language === 'en' ? 'Arabic' : 'English'}`}
          >
            <Globe className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400" />
            <span>{language === 'en' ? 'عربي' : 'EN'}</span>
          </button>

          {/* Theme Toggle (Light / Dark / System) */}
          <button
            type="button"
            onClick={handleNextTheme}
            className="touch-target flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring transition"
            aria-label={`Current theme: ${theme}. Click to change.`}
            title={`Theme: ${theme}`}
          >
            {theme === 'light' && <Sun className="h-4 w-4 text-amber-500" />}
            {theme === 'dark' && <Moon className="h-4 w-4 text-teal-400" />}
            {theme === 'system' && <Laptop className="h-4 w-4 text-[var(--text-muted)]" />}
          </button>
        </div>
      </div>
    </header>
  );
};

