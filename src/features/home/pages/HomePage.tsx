import React from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore } from '@/dev/dev-store';
import { STUB_PROFILES, type UserRole } from '@/core/auth/auth-stub';
import { featureRegistry } from '@/features/_registry';
import { Link, useLocation } from 'react-router-dom';
import {
  ArrowRight,
  Lock,
  Sparkles,
  CheckCircle2,
  Calendar,
  Search,
  UserCheck,
  Server,
} from 'lucide-react';
import { Badge, StatusBadge } from '@/shared/ui';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';

/** 'medical-records' -> 'medicalRecords' so card titles resolve to features.<id>.title in the locale files. */
const toCamelCase = (id: string) => id.replace(/-([a-z])/g, (_, char: string) => char.toUpperCase());

const HomePage: React.FC = () => {
  const { t } = useTranslation('common');
  const { role, setRole, language, endpointModes } = useDevStore();
  const location = useLocation();
  const accessDenied = (location.state as { accessDeniedFeature?: string } | null)?.accessDeniedFeature === 'medical-records';
  const profile = STUB_PROFILES[role];

  const careFeatures = featureRegistry.filter((f) => f.section === 'care');
  const knowledgeFeatures = featureRegistry.filter((f) => f.section === 'knowledge');

  // Calculates whether any endpoints of a feature are running real
  const getFeatureMode = (featureId: string): 'mock' | 'live' => {
    if (featureId === 'medical-records') return 'mock';
    let endpointPrefix = 'M';
    if (featureId === 'patients') {
      endpointPrefix = 'P';
    } else if (featureId === 'knowledge' || featureId === 'education') {
      endpointPrefix = 'N';
    }
    const matchingModes = Object.entries(endpointModes).filter(([id]) =>
      id.startsWith(endpointPrefix)
    );
    const hasLive = matchingModes.some(([, mode]) => mode === 'real');
    return hasLive ? 'live' : 'mock';
  };

  return (
    <div className="space-y-10 text-start">
      {accessDenied && <p role="alert" className="rounded-xl border border-[var(--border-default)] p-4 text-sm">{t('messages.medicalRecordsAccessDenied')}</p>}
      {/* Welcome Hero Hub */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="relative overflow-hidden rounded-2xl border border-[var(--border-default)] bg-gradient-to-br from-teal-500/10 via-[var(--surface-card)] to-[var(--surface-card)] p-6 sm:p-8 shadow-xs">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 rounded-full bg-teal-500/15 px-3 py-1 text-xs font-semibold text-teal-800 dark:text-teal-300">
              <Sparkles className="h-3.5 w-3.5" />
              <span>{t('home.demoBadge', { defaultValue: 'Synthetic Medical Demo • Cairo Timezone (+02:00)' })}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-extrabold text-[var(--text-primary)] tracking-tight">
              {t('appName')} Hub
            </h1>

            <p className="text-xs sm:text-sm text-[var(--text-secondary)] max-w-xl leading-relaxed">
              {t('home.heroDesc', { defaultValue: 'Unified workspace for clinical and patient workflows. You are actively signed in as' })}{' '}
              <strong className="text-[var(--text-primary)] font-semibold">{profile.name}</strong> ({profile.email}).
            </p>
          </div>

          {/* Quick Context Status Card */}
          <div className="flex flex-col gap-2 rounded-xl bg-[var(--surface-card)] p-4 border border-[var(--border-default)] text-xs text-[var(--text-secondary)] shadow-xs min-w-[240px]">
            <div className="flex items-center justify-between pb-2 border-b border-[var(--border-subtle)]">
              <span className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                <UserCheck className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <span>{t('home.simulatedRole', { defaultValue: 'Simulated Role:' })}</span>
              </span>
              <span className="font-bold capitalize text-teal-700 dark:text-teal-300 bg-teal-500/10 px-2 py-0.5 rounded">
                {t(`roles.${profile.role}`, { defaultValue: profile.role })}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span>{t('home.activeLanguage', { defaultValue: 'Active Language:' })}</span>
              <span className="font-mono font-bold uppercase">{language}</span>
            </div>
            <div className="flex items-center justify-between">
              <span>{t('home.gatewaySecurity', { defaultValue: 'Gateway Security:' })}</span>
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <Server className="h-3 w-3" />
                <span>X-MedAssist-Key</span>
              </span>
            </div>
          </div>
        </div>
      </div>
      </ScrollAnimation>

      {/* Section 1: Mazen's Features (Care & Appointments) */}
      <section className="space-y-4">
        <ScrollAnimation variant="fade-up" delay={100}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border-b border-[var(--border-default)] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Calendar className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                {t('sections.care')}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {t('sections.careSubtitle')}
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-semibold text-[var(--text-muted)] self-start sm:self-auto">
            Endpoints P1 – P5 • S1 – S5 • M1 – M13
          </span>
        </div>
        </ScrollAnimation>

        <ScrollAnimation variant="fade-up" delay={200}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {careFeatures.map((feature) => {
            const Icon = feature.icon;
            const isAllowed = feature.roles.length === 0 || feature.roles.includes(role);
            const liveMode = getFeatureMode(feature.id);

            return (
              <div
                key={feature.id}
                className={`relative flex flex-col justify-between rounded-2xl border p-5 transition duration-200 ${
                  isAllowed
                    ? 'border-[var(--border-default)] bg-[var(--surface-card)] hover:border-teal-500/60 hover:shadow-md'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 opacity-80'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top tags row */}
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={liveMode} />
                      <Badge variant="neutral" size="sm">
                        {feature.owner}
                      </Badge>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {t(`features.${toCamelCase(feature.id)}.title`)}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                      {t(feature.descriptionKey)}
                    </p>
                  </div>

                  {feature.id === 'patients' && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Link
                        to="/patients"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ① Registry (P1–P2)
                      </Link>
                      <Link
                        to="/patients/pat_001"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ② & 🔊 Read-Aloud (P3–P4)
                      </Link>
                      <Link
                        to="/patients/briefing"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ⑬ Daily Briefing (P5)
                      </Link>
                      <Link
                        to="/patients/gateway"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ⚙️ Gateway (S1–S5)
                      </Link>
                    </div>
                  )}
                </div>

                {/* Bottom Action Area */}
                <div className="mt-6 pt-3.5 border-t border-[var(--border-subtle)]">
                  {isAllowed ? (
                    <Link
                      to={`/${feature.id}`}
                      className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
                    >
                      <span>{t('status.open')}</span>
                      <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                    </Link>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-1.5 rounded-lg bg-[var(--surface-subtle)] py-2 text-xs font-medium text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        <Lock className="h-3.5 w-3.5" />
                        <span>
                          {t('status.restricted')} (Requires {feature.roles.join(' / ')})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRole(feature.roles[0] as UserRole)}
                        className="w-full text-center text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                      >
                        {t('status.switchToTest')} ({feature.roles[0]})
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </ScrollAnimation>
      </section>

      {/* Section 2: Nourhan's Features (Knowledge & Education) */}
      <section className="space-y-4">
        <ScrollAnimation variant="fade-up" delay={100}>
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 border-b border-[var(--border-default)] pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Search className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-bold text-[var(--text-primary)]">
                {t('sections.knowledge')}
              </h2>
              <p className="text-xs text-[var(--text-secondary)]">
                {t('sections.knowledgeSubtitle')}
              </p>
            </div>
          </div>
          <span className="text-xs font-mono font-semibold text-[var(--text-muted)] self-start sm:self-auto">
            Endpoints N1 – N10
          </span>
        </div>
        </ScrollAnimation>

        <ScrollAnimation variant="fade-up" delay={200}>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {knowledgeFeatures.map((feature) => {
            const Icon = feature.icon;
            const isAllowed = feature.roles.length === 0 || feature.roles.includes(role);
            const liveMode = getFeatureMode(feature.id);

            return (
              <div
                key={feature.id}
                className={`relative flex flex-col justify-between rounded-2xl border p-5 transition duration-200 ${
                  isAllowed
                    ? 'border-[var(--border-default)] bg-[var(--surface-card)] hover:border-teal-500/60 hover:shadow-md'
                    : 'border-[var(--border-subtle)] bg-[var(--surface-subtle)]/70 opacity-80'
                }`}
              >
                <div className="space-y-3.5">
                  {/* Top tags row */}
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="flex items-center gap-1.5">
                      <StatusBadge status={liveMode} />
                      <Badge variant="neutral" size="sm">
                        {feature.owner}
                      </Badge>
                    </div>
                  </div>

                  {/* Title & Description */}
                  <div className="space-y-1">
                    <h3 className="text-base font-bold text-[var(--text-primary)]">
                      {t(`features.${toCamelCase(feature.id)}.title`)}
                    </h3>
                    <p className="text-xs text-[var(--text-secondary)] leading-relaxed line-clamp-3">
                      {t(feature.descriptionKey)}
                    </p>
                  </div>

                  {feature.id === 'patients' && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      <Link
                        to="/patients"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ① Registry (P1–P2)
                      </Link>
                      <Link
                        to="/patients/pat_001"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ② & 🔊 Read-Aloud (P3–P4)
                      </Link>
                      <Link
                        to="/patients/briefing"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ⑬ Daily Briefing (P5)
                      </Link>
                      <Link
                        to="/patients/gateway"
                        className="rounded-md bg-teal-500/10 px-2 py-1 text-[11px] font-semibold text-teal-700 dark:text-teal-300 hover:bg-teal-500/20 transition"
                      >
                        ⚙️ Gateway (S1–S5)
                      </Link>
                    </div>
                  )}
                </div>

                {/* Bottom Action Area */}
                <div className="mt-6 pt-3.5 border-t border-[var(--border-subtle)]">
                  {isAllowed ? (
                    <Link
                      to={`/${feature.id}`}
                      className="inline-flex w-full min-h-[44px] items-center justify-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white shadow-xs hover:bg-teal-500 focus-ring transition"
                    >
                      <span>{t('status.open')}</span>
                      <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                    </Link>
                  ) : (
                    <div className="space-y-2">
                      <div className="flex items-center justify-center gap-1.5 rounded-lg bg-[var(--surface-subtle)] py-2 text-xs font-medium text-[var(--text-muted)] border border-[var(--border-subtle)]">
                        <Lock className="h-3.5 w-3.5" />
                        <span>
                          {t('status.restricted')} (Requires {feature.roles.join(' / ')})
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => setRole(feature.roles[0] as UserRole)}
                        className="w-full text-center text-[11px] font-semibold text-teal-600 dark:text-teal-400 hover:underline"
                      >
                        {t('status.switchToTest')} ({feature.roles[0]})
                      </button>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Coming soon placeholder card */}
          <ScrollAnimation variant="zoom-in" delay={200}>
          <div className="flex flex-col justify-between rounded-2xl border-2 border-dashed border-[var(--border-default)] p-5 bg-[var(--surface-subtle)]/30">
            <div className="space-y-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[var(--surface-subtle)] text-[var(--text-muted)] border border-[var(--border-default)]">
                <CheckCircle2 className="h-5 w-5" />
              </div>
              <div className="space-y-1">
                <h3 className="text-base font-bold text-[var(--text-muted)]">
                  {t('sections.comingSoon')}
                </h3>
                <p className="text-xs text-[var(--text-muted)] leading-relaxed">
                  {t('sections.comingSoonDesc')}
                </p>
              </div>
            </div>
            <div className="mt-6 pt-3.5 border-t border-dashed border-[var(--border-default)] text-[11px] font-mono text-[var(--text-muted)]">
              {t('home.modularArch', { defaultValue: 'Modular Registry Architecture (Zero Coupling)' })}
            </div>
          </div>
          </ScrollAnimation>
        </div>
        </ScrollAnimation>
      </section>
    </div>
  );
};

export default HomePage;
