import React, { useEffect, useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './query-client';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore, applyThemeClass } from '@/core/preferences/preferences.store';
import { ToastProvider, TooltipProvider } from '@/shared/ui';
import i18n from '@/core/i18n/i18n';

interface ProvidersProps {
  children: React.ReactNode;
}

export const Providers: React.FC<ProvidersProps> = ({ children }) => {
  const theme = usePreferencesStore((state) => state.theme);
  const language = usePreferencesStore((state) => state.language);

  // Mark session hydration active synchronously on boot so ProtectedRoute waits instead of redirecting to /login on F5
  useState(() => {
    const state = useAuthStore.getState();
    if (!state.isInitialized && !state.isInitializing) {
      useAuthStore.setState({ isInitializing: true });
    }
    return true;
  });

  // Hydrate server-verified auth session from HttpOnly cookie on boot
  useEffect(() => {
    void useAuthStore.getState().initializeAuth();
  }, []);

  // Synchronize theme changes
  useEffect(() => {
    applyThemeClass(theme);

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleSystemThemeChange = () => {
      if (usePreferencesStore.getState().theme === 'system') {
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
