import React, { useEffect } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './query-client';
import { useDevStore, applyThemeClass } from '@/dev/dev-store';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import i18n from '@/core/i18n/i18n';

interface ProvidersProps {
  children: React.ReactNode;
}

export const Providers: React.FC<ProvidersProps> = ({ children }) => {
  const theme = useDevStore((state) => state.theme);
  const language = useDevStore((state) => state.language);

  // Synchronize theme changes
  useEffect(() => {
    applyThemeClass(theme);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = () => {
      if (useDevStore.getState().theme === 'system') {
        applyThemeClass('system');
      }
    };

    mediaQuery.addEventListener('change', handleSystemThemeChange);
    return () => mediaQuery.removeEventListener('change', handleSystemThemeChange);
  }, [theme]);

  // Synchronize language and text direction
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dir = language === 'ar' ? 'rtl' : 'ltr';
    if (i18n.language !== language) {
      i18n.changeLanguage(language);
    }
  }, [language]);

  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <ToastProvider>
          {children}
        </ToastProvider>
      </TooltipProvider>
    </QueryClientProvider>
  );
};
