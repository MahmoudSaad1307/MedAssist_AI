import React from 'react';
import { NavLink } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useDevStore } from '@/dev/dev-store';
import { featureRegistry } from '@/features/_registry';
import { Home, Lock, ShieldCheck } from 'lucide-react';

interface SidebarProps {
  onItemClick?: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({ onItemClick }) => {
  const { t } = useTranslation('common');
  const { role } = useDevStore();

  const careFeatures = featureRegistry.filter((f) => f.section === 'care');
  const knowledgeFeatures = featureRegistry.filter((f) => f.section === 'knowledge');

  return (
    <aside className="flex h-full w-[var(--sidebar-width)] flex-col border-e border-[var(--border-default)] bg-[var(--surface-card)] transition-colors">
      <div className="flex-1 overflow-y-auto px-3.5 py-4 space-y-6">
        {/* Main Hub link */}
        <div className="space-y-1">
          <NavLink
            to="/"
            end
            onClick={onItemClick}
            className={({ isActive }) =>
              `flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-semibold transition focus-ring ${
                isActive
                  ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 font-bold'
                  : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
              }`
            }
          >
            <Home className="h-4 w-4" />
            <span>{t('nav.home')}</span>
          </NavLink>
        </div>

        {/* Section 1: Mazen's Features */}
        <div className="space-y-1.5">
          <div className="px-3 text-[10px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
            {t('sections.care')}
          </div>
          <nav className="space-y-1">
            {careFeatures.map((feature) => {
              const Icon = feature.icon;
              const isAllowed = feature.roles.length === 0 || feature.roles.includes(role);

              if (!isAllowed) {
                return (
                  <div
                    key={feature.id}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-[var(--text-muted)] opacity-60 cursor-not-allowed"
                    title={`Not permitted for role: ${role}`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      <span>{t(`nav.${feature.id}`)}</span>
                    </div>
                    <Lock className="h-3.5 w-3.5" />
                  </div>
                );
              }

              return (
                <NavLink
                  key={feature.id}
                  to={`/${feature.id}`}
                  onClick={onItemClick}
                  className={({ isActive }) =>
                    `flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition focus-ring ${
                      isActive
                        ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
                    }`
                  }
                >
                  <div className="flex items-center gap-3">
                    <Icon className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span>{t(`nav.${feature.id}`)}</span>
                  </div>
                  <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                    MOCK
                  </span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Section 2: Nourhan's Features */}
        <div className="space-y-1.5">
          <div className="px-3 text-[10px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
            {t('sections.knowledge')}
          </div>
          <nav className="space-y-1">
            {knowledgeFeatures.map((feature) => {
              const Icon = feature.icon;
              const isAllowed = feature.roles.length === 0 || feature.roles.includes(role);

              if (!isAllowed) {
                return (
                  <div
                    key={feature.id}
                    className="flex items-center justify-between rounded-lg px-3 py-2 text-xs text-[var(--text-muted)] opacity-60 cursor-not-allowed"
                    title={`Not permitted for role: ${role}`}
                  >
                    <div className="flex items-center gap-3">
                      <Icon className="h-4 w-4" />
                      <span>{t(`nav.${feature.id}`)}</span>
                    </div>
                    <Lock className="h-3.5 w-3.5" />
                  </div>
                );
              }

              return (
                <NavLink
                  key={feature.id}
                  to={`/${feature.id}`}
                  onClick={onItemClick}
                  className={({ isActive }) =>
                    `flex items-center justify-between rounded-lg px-3 py-2 text-xs font-medium transition focus-ring ${
                      isActive
                        ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 font-semibold'
                        : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
                    }`
                  }
                >
                  <div className="flex items-center gap-3">
                    <Icon className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span>{t(`nav.${feature.id}`)}</span>
                  </div>
                  <span className="rounded bg-amber-500/10 px-1.5 py-0.5 text-[9px] font-semibold text-amber-700 dark:text-amber-400">
                    MOCK
                  </span>
                </NavLink>
              );
            })}
          </nav>
        </div>

        {/* Component Lab Demo link (only in DEV) */}
        {import.meta.env.DEV && (
          <div className="space-y-1.5 pt-4 border-t border-[var(--border-default)]">
            <div className="px-3 text-[10px] font-bold tracking-wider uppercase text-[var(--text-muted)]">
              {t('sidebar.devLab')}
            </div>
            {/* <NavLink
              to="/dev/components"
              onClick={onItemClick}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-lg px-3 py-2 text-xs font-medium transition focus-ring ${
                  isActive
                    ? 'bg-teal-500/15 text-teal-700 dark:text-teal-300 font-semibold'
                    : 'text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)]'
                }`
              }
            >
              <Layers className="h-4 w-4 text-teal-600 dark:text-teal-400" />
              <span>{t('nav.devComponents')}</span>
            </NavLink> */}
          </div>
        )}
      </div>

      {/* Footer / Safety Badge */}
      <div className="p-3 border-t border-[var(--border-default)] bg-[var(--surface-subtle)]/50">
        <div className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)]">
          <ShieldCheck className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
          <span className="leading-tight">
            {t('sidebar.disclaimer')}
          </span>
        </div>
      </div>
    </aside>
  );
};

