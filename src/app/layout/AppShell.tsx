import React, { useState, useEffect } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { TopBar } from './TopBar';
import { Sidebar } from './Sidebar';
import { MobileDrawer } from './MobileDrawer';
import { SkipToContent } from './SkipToContent';
import { Breadcrumbs } from '@/shared/ui/Breadcrumbs';
import { DevPanel } from '@/dev/DevPanel';
import { RouteProgressBar } from '@/shared/ui/RouteProgressBar';
import { PageTransition } from '@/shared/ui/PageTransition';
import { featureRegistry } from '@/features/_registry';
import { useTranslation } from 'react-i18next';

export const AppShell: React.FC = () => {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const location = useLocation();
  const { t, i18n } = useTranslation('common');

  // Accessibility: Update document.title and move focus to heading on route change
  useEffect(() => {
    const pathSegments = location.pathname.split('/').filter(Boolean);
    const appName = t('appName', { defaultValue: 'MedAssist AI' });

    if (pathSegments.length === 0) {
      document.title = `${appName} | ${t('nav.home', { defaultValue: 'Home Hub' })}`;
    } else {
      const featureId = pathSegments[0];
      const matchedFeature = featureRegistry.find((f) => f.id === featureId);
      const featureTitle = matchedFeature
        ? t(matchedFeature.titleKey, { defaultValue: featureId })
        : pathSegments[0]?.toUpperCase() || '';

      document.title = `${appName} | ${featureTitle}`;
    }

    const heading = document.querySelector<HTMLElement>('main h1');
    if (heading) {
      heading.setAttribute('tabindex', '-1');
      heading.focus();
    }
  }, [location.pathname, i18n.language, t]);

  return (
    <div className="min-h-screen flex flex-col bg-[var(--surface-page)] text-[var(--text-primary)]">
      <RouteProgressBar />
      <SkipToContent />

      {/* Top Header */}
      <TopBar onToggleMobileMenu={() => setMobileMenuOpen(true)} />

      {/* Main Body with Sidebar + Content */}
      <div className="flex-1 flex mx-auto w-full max-w-[var(--content-max-width)]">
        {/* Desktop Sidebar */}
        <div className="hidden md:block shrink-0">
          <Sidebar />
        </div>

        {/* Mobile Drawer */}
        <MobileDrawer
          isOpen={mobileMenuOpen}
          onClose={() => setMobileMenuOpen(false)}
        />

        {/* Main Content Area */}
        <main
          id="main-content"
          tabIndex={-1}
          className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 outline-none"
        >
          <Breadcrumbs />
          <PageTransition>
            <Outlet />
          </PageTransition>
        </main>
      </div>

      {/* Floating Developer Sandbox Panel (only when explicitly enabled) */}
      {import.meta.env.DEV && import.meta.env.VITE_ENABLE_DEV_SANDBOX === 'true' && <DevPanel />}
    </div>
  );
};
