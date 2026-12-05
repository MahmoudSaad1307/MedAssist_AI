import React from 'react';
import { useTranslation } from 'react-i18next';
import { useDevStore, type EndpointMode } from './dev-store';
import type { UserRole } from '@/core/auth/auth-stub';
import {
  Wrench,
  X,
  RotateCcw,
  Sliders,
  ShieldAlert,
  Server,
  User,
  Globe,
  SunMoon,
  Zap,
} from 'lucide-react';

const CONTRACT_ERROR_CODES = [
  'INVALID_INPUT',
  'UNAUTHORIZED',
  'INTERNAL_ERROR',
  'AI_INVALID_OUTPUT',
  'AI_UNAVAILABLE',
  'TIMEOUT',
  'INTENT_NOT_UNDERSTOOD',
  'INVALID_DATE_RANGE',
  'DOCTOR_NOT_FOUND',
  'PATIENT_NOT_FOUND',
  'SLOT_NOT_FOUND',
  'SLOT_TAKEN',
  'APPOINTMENT_NOT_FOUND',
  'ALREADY_CANCELLED',
  'APPOINTMENT_NOT_EDITABLE',
  'REMINDER_NOT_FOUND',
  'REMINDER_ALREADY_HANDLED',
  'FOLLOWUP_NOT_FOUND',
  'FOLLOWUP_EXPIRED',
  'FOLLOWUP_ALREADY_ANSWERED',
  'UNSUPPORTED_LANGUAGE',
  'UNSUPPORTED_FILE_TYPE',
  'FILE_NOT_FOUND',
  'DOCUMENT_NOT_FOUND',
  'DOCUMENT_IN_USE',
  'CONTENT_NOT_FOUND',
  'CONTENT_NOT_APPROVED',
  'NO_SOURCES_FOUND',
  'ENTITY_NOT_FOUND',
  'ALREADY_REVIEWED',
  'TEXT_TOO_LONG',
  'TTS_UNAVAILABLE',
  'AUDIO_NOT_FOUND',
  'TRANSCRIPTION_FAILED',
  'STT_UNAVAILABLE',
];

const ENDPOINT_LABELS: Record<string, { label: string; owner: string }> = {
  P1: { label: 'P1: Register Patient', owner: 'Mahmoud' },
  P2: { label: 'P2: List & Retrieve Patients', owner: 'Mahmoud' },
  P3: { label: 'P3: AI Record Summarization', owner: 'Mahmoud' },
  P4: { label: 'P4: Read-Aloud Medical Record', owner: 'Mahmoud' },
  P5: { label: 'P5: Daily Doctor Briefing', owner: 'Mahmoud' },
  S1: { label: 'S1: Text-to-Speech (TTS)', owner: 'Mahmoud (Gateway)' },
  S2: { label: 'S2: Structured LLM Gateway', owner: 'Mahmoud (Gateway)' },
  S3: { label: 'S3: Embeddings (768-dim)', owner: 'Mahmoud (Gateway)' },
  S4: { label: 'S4: Doctor Approval Gate', owner: 'Mahmoud / Karim' },
  S5: { label: 'S5: Clinical Audit Trail', owner: 'Mahmoud (Gateway)' },
  S6: { label: 'S6: Speech-to-Text (STT)', owner: 'Beshoy' },
  M1: { label: 'M1: Parse Intent', owner: 'Mazen' },
  M2: { label: 'M2: Free Slots', owner: 'Mazen' },
  M3: { label: 'M3: Book Appointment', owner: 'Mazen' },
  M4: { label: 'M4: List Appointments', owner: 'Mazen' },
  M5: { label: 'M5: Cancel Appointment', owner: 'Mazen' },
  M6: { label: 'M6: Reschedule Appointment', owner: 'Mazen' },
  M7: { label: 'M7: Get Preferences', owner: 'Mazen' },
  M8: { label: 'M8: Save Preferences', owner: 'Mazen' },
  M9: { label: 'M9: List Reminders', owner: 'Mazen' },
  M10: { label: 'M10: Reminder Ack', owner: 'Mazen' },
  M11: { label: 'M11: Get Follow-up', owner: 'Mazen' },
  M12: { label: 'M12: Reply Follow-up', owner: 'Mazen' },
  M13: { label: 'M13: Doctor Follow-ups', owner: 'Mazen' },
  N1: { label: 'N1: Knowledge Search', owner: 'Nourhan' },
  N2: { label: 'N2: Upload Document', owner: 'Nourhan' },
  N3: { label: 'N3: List Documents', owner: 'Nourhan' },
  N4: { label: 'N4: Document Status', owner: 'Nourhan' },
  N5: { label: 'N5: Delete Document', owner: 'Nourhan' },
  N6: { label: 'N6: Re-ingest Document', owner: 'Nourhan' },
  N7: { label: 'N7: List Education', owner: 'Nourhan' },
  N8: { label: 'N8: Get Education Item', owner: 'Nourhan' },
  N9: { label: 'N9: Generate Education', owner: 'Nourhan' },
  N10: { label: 'N10: Pending Review Queue', owner: 'Nourhan' },
  F1: { label: 'F1: Upload Medical Document', owner: 'Marwan' },
  F2: { label: 'F2: List Medical Documents', owner: 'Marwan' },
  F3: { label: 'F3: Get Medical Document', owner: 'Marwan' },
  F4: { label: 'F4: Analyze / Retry Document', owner: 'Marwan' },
  F5: { label: 'F5: Lab Review (verify/correct/flag)', owner: 'Marwan' },
  F7: { label: 'F7: Lab Trend (validated only)', owner: 'Marwan' },
  F8: { label: 'F8: Lab Extractions per Document', owner: 'Marwan' },
  F9: { label: 'F9: Validated Lab Observations', owner: 'Marwan' },
};

export const DevPanel: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const {
    role,
    setRole,
    language,
    setLanguage,
    theme,
    setTheme,
    isDevPanelOpen,
    toggleDevPanel,
    latencyMs,
    setLatencyMs,
    forcedErrorCode,
    setForcedErrorCode,
    endpointModes,
    setEndpointMode,
    setAllEndpointModes,
    resetEndpointsToDefault,
  } = useDevStore();

  // Show only in DEV mode
  if (!import.meta.env.DEV) {
    return null;
  }

  const handleLangChange = (newLang: 'en' | 'ar') => {
    setLanguage(newLang);
    i18n.changeLanguage(newLang);
  };

  return (
    <>
      {/* Floating Trigger Button */}
      <button
        type="button"
        onClick={toggleDevPanel}
        aria-label="Toggle Developer Panel"
        className="fixed bottom-4 end-4 z-50 flex items-center gap-2 rounded-full bg-neutral-900 px-3.5 py-2.5 text-xs font-semibold text-white shadow-xl transition hover:bg-neutral-800 focus-ring dark:bg-teal-700 dark:hover:bg-teal-800 border border-neutral-700/50"
      >
        <Wrench className="h-4 w-4 text-teal-400 dark:text-white" />
        <span>Dev Panel</span>
        {forcedErrorCode && (
          <span className="flex h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
        )}
      </button>

      {/* Slide-over Drawer */}
      {isDevPanelOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="dev-panel-heading"
          className="fixed inset-0 z-50 flex justify-end bg-black/40 backdrop-blur-xs transition-opacity"
        >
          <div className="relative flex h-full w-full max-w-md flex-col bg-[var(--surface-card)] text-[var(--text-primary)] shadow-2xl border-s border-[var(--border-default)]">
            {/* Header */}
            <div className="flex items-center justify-between border-b border-[var(--border-default)] px-5 py-4">
              <div className="flex items-center gap-2.5">
                <div className="rounded-lg bg-teal-500/10 p-2 text-teal-600 dark:text-teal-400">
                  <Sliders className="h-5 w-5" />
                </div>
                <div>
                  <h2 id="dev-panel-heading" className="text-base font-bold">
                    {t('devPanel.title', { defaultValue: 'Developer Sandbox' })}
                  </h2>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {t('devPanel.subtitle', { defaultValue: 'MedAssist Mock & Contract Tester' })}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={toggleDevPanel}
                className="rounded-md p-1.5 text-[var(--text-muted)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring"
                aria-label="Close Developer Panel"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Content */}
            <div className="flex-1 overflow-y-auto px-5 py-4 space-y-6 text-sm">
              {/* Role Simulation */}
              <section className="space-y-2">
                <span className="flex items-center gap-2 font-semibold text-xs tracking-wider uppercase text-[var(--text-muted)]">
                  <User className="h-3.5 w-3.5" />
                  <span>Simulated User Role</span>
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(['patient', 'doctor', 'admin'] as UserRole[]).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setRole(r)}
                      className={`py-2 px-3 rounded-lg text-xs font-medium capitalize border transition ${
                        role === r
                          ? 'bg-teal-600 text-white border-teal-600 shadow-xs'
                          : 'bg-[var(--surface-card)] border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </section>

              {/* Language & Theme */}
              <div className="grid grid-cols-2 gap-4">
                <section className="space-y-2">
                  <span className="flex items-center gap-2 font-semibold text-xs tracking-wider uppercase text-[var(--text-muted)]">
                    <Globe className="h-3.5 w-3.5" />
                    <span>Language / RTL</span>
                  </span>
                  <div className="grid grid-cols-2 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleLangChange('en')}
                      className={`py-1.5 px-2.5 rounded-md text-xs font-medium border ${
                        language === 'en'
                          ? 'bg-neutral-800 text-white border-neutral-800 dark:bg-neutral-200 dark:text-neutral-900'
                          : 'border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      EN (LTR)
                    </button>
                    <button
                      type="button"
                      onClick={() => handleLangChange('ar')}
                      className={`py-1.5 px-2.5 rounded-md text-xs font-medium border font-sans ${
                        language === 'ar'
                          ? 'bg-neutral-800 text-white border-neutral-800 dark:bg-neutral-200 dark:text-neutral-900'
                          : 'border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      عربي (RTL)
                    </button>
                  </div>
                </section>

                <section className="space-y-2">
                  <span className="flex items-center gap-2 font-semibold text-xs tracking-wider uppercase text-[var(--text-muted)]">
                    <SunMoon className="h-3.5 w-3.5" />
                    <span>Theme</span>
                  </span>
                  <div className="grid grid-cols-3 gap-1">
                    {(['light', 'dark', 'system'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setTheme(t)}
                        className={`py-1.5 px-2 rounded-md text-xs font-medium capitalize border ${
                          theme === t
                            ? 'bg-teal-600 text-white border-teal-600'
                            : 'border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </section>
              </div>

              {/* Network Latency Slider */}
              <section className="space-y-2">
                <div className="flex justify-between items-center">
                  <label htmlFor="latency-slider" className="font-semibold text-xs tracking-wider uppercase text-[var(--text-muted)]">
                    {t('devPanel.latency', { defaultValue: 'Simulated Latency' })}: {latencyMs} ms
                  </label>
                  <span className="text-xs text-[var(--text-muted)]">300–900ms standard</span>
                </div>
                <input
                  id="latency-slider"
                  type="range"
                  min="0"
                  max="3000"
                  step="50"
                  value={latencyMs}
                  onChange={(e) => setLatencyMs(Number(e.target.value))}
                  className="w-full accent-teal-600 cursor-pointer"
                />
              </section>

              {/* Force Contract Error Code */}
              <section className="space-y-2 rounded-xl bg-amber-500/10 p-3.5 border border-amber-500/20">
                <label
                  htmlFor="forced-error-select"
                  className="flex items-center gap-1.5 font-semibold text-xs text-amber-700 dark:text-amber-400"
                >
                  <ShieldAlert className="h-4 w-4" />
                  <span>{t('devPanel.forceError', { defaultValue: 'Force Error Simulation' })}</span>
                </label>
                <p className="text-xs text-[var(--text-secondary)]">
                  Forces any endpoint call to fail immediately with a contract code.
                </p>
                <select
                  id="forced-error-select"
                  value={forcedErrorCode || ''}
                  onChange={(e) => setForcedErrorCode(e.target.value || null)}
                  className="w-full rounded-md border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-2 text-xs font-mono focus-ring"
                >
                  <option value="">{t('devPanel.noError', { defaultValue: 'Normal Mode (No Forced Error)' })}</option>
                  {CONTRACT_ERROR_CODES.map((code) => (
                    <option key={code} value={code}>
                      {code}
                    </option>
                  ))}
                </select>
              </section>

              {/* Per-Endpoint Mock/Real Toggle Table */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Server className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                    <span className="font-semibold text-xs tracking-wider uppercase text-[var(--text-muted)]">
                      {t('devPanel.endpoints', { defaultValue: 'Endpoint Routing Table' })}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => setAllEndpointModes('real')}
                      className="flex items-center gap-1 text-xs text-emerald-600 dark:text-emerald-400 hover:underline"
                    >
                      <Zap className="h-3 w-3" />
                      <span>{t('devPanel.allReal', { defaultValue: 'Set All To Real' })}</span>
                    </button>
                    <button
                      type="button"
                      onClick={resetEndpointsToDefault}
                      className="flex items-center gap-1 text-xs text-teal-600 dark:text-teal-400 hover:underline"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>{t('devPanel.reset', { defaultValue: 'Reset All' })}</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-lg border border-[var(--border-default)] overflow-hidden divide-y divide-[var(--border-default)] max-h-64 overflow-y-auto">
                  {Object.entries(ENDPOINT_LABELS).map(([id, info]) => {
                    const mode = endpointModes[id] || 'mock';
                    return (
                      <div
                        key={id}
                        className="flex items-center justify-between p-2.5 bg-[var(--surface-card)] hover:bg-[var(--surface-subtle)] text-xs"
                      >
                        <div>
                          <div className="font-medium text-[var(--text-primary)]">
                            {info.label}
                          </div>
                          <div className="text-[10px] text-[var(--text-muted)]">
                            Owner: {info.owner}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 bg-[var(--surface-subtle)] p-0.5 rounded-md border border-[var(--border-default)]">
                          {(['mock', 'real'] as EndpointMode[]).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => setEndpointMode(id, m)}
                              className={`px-2 py-1 rounded text-[11px] font-medium capitalize transition ${
                                mode === m
                                  ? m === 'mock'
                                    ? 'bg-amber-600 text-white font-semibold'
                                    : 'bg-emerald-600 text-white font-semibold'
                                  : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                              }`}
                            >
                              {m}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Footer */}
            <div className="border-t border-[var(--border-default)] p-4 bg-[var(--surface-subtle)] flex items-center justify-between text-xs text-[var(--text-muted)]">
              <span>Settings auto-persisted in local storage</span>
              <button
                type="button"
                onClick={toggleDevPanel}
                className="px-3 py-1.5 bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 rounded-md font-medium"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
