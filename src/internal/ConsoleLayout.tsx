import { lazy, Suspense, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Lock, ShieldAlert } from 'lucide-react';
import { consoleApi } from './console.api';
import { useConsoleStore } from './console.store';
import { HealthTab } from './tabs/HealthTab';
import { ConfigTab } from './tabs/ConfigTab';
import { FlagsTab } from './tabs/FlagsTab';
import { ApiTesterTab } from './tabs/ApiTesterTab';
import { SandboxTab } from './tabs/SandboxTab';
import { JobsTab } from './tabs/JobsTab';
import { AiRunsTab } from './tabs/AiRunsTab';
import { AuditTab } from './tabs/AuditTab';

const LazyClientMocksTab = __MOCKS_ENABLED__
  ? lazy(() => import('./tabs/ClientMocksTab').then((m) => ({ default: m.ClientMocksTab })))
  : null;

type TabKey =
  | 'health'
  | 'config'
  | 'flags'
  | 'api-tester'
  | 'sandbox'
  | 'jobs'
  | 'ai-runs'
  | 'audit'
  | 'mocks';

const BASE_TABS: Array<{ key: TabKey; label: string }> = [
  { key: 'health', label: 'Health' },
  { key: 'config', label: 'Config' },
  { key: 'flags', label: 'Flags' },
  { key: 'api-tester', label: 'API Tester' },
  { key: 'sandbox', label: 'Sandbox' },
  { key: 'jobs', label: 'Jobs' },
  { key: 'ai-runs', label: 'AI Runs' },
  { key: 'audit', label: 'Audit' },
];

export function ConsoleLayout() {
  const { env, expiresAt, sandbox, lockLocally } = useConsoleStore();
  const [activeTab, setActiveTab] = useState<TabKey>('health');
  const [secondsLeft, setSecondsLeft] = useState<number>(0);

  useEffect(() => {
    const updateCountdown = () => {
      if (!expiresAt) {
        setSecondsLeft(0);
        return;
      }
      const left = Math.max(0, Math.floor((expiresAt - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) {
        lockLocally();
      }
    };
    updateCountdown();
    const timer = setInterval(updateCountdown, 1000);
    return () => clearInterval(timer);
  }, [expiresAt, lockLocally]);

  const handleLock = async () => {
    try {
      await consoleApi.lock();
    } finally {
      lockLocally();
    }
  };

  const tabs =
    __MOCKS_ENABLED__ && LazyClientMocksTab
      ? [...BASE_TABS, { key: 'mocks' as const, label: 'Client Mocks' }]
      : BASE_TABS;

  const mins = Math.floor(secondsLeft / 60);
  const secs = String(secondsLeft % 60).padStart(2, '0');

  return (
    <div dir="ltr" className="min-h-screen bg-slate-100 text-slate-900">
      <div className="bg-red-700 px-4 py-2 text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs font-semibold tracking-wide">
            <ShieldAlert className="h-4 w-4 shrink-0" />
            <span>INTERNAL CONSOLE</span>
            <span className="rounded bg-red-900/70 px-2 py-0.5 uppercase">{env}</span>
            {sandbox && (
              <span className="rounded bg-amber-400 px-2 py-0.5 text-slate-950">SANDBOX SCHEMA ACTIVE</span>
            )}
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="font-mono text-red-100">Auto-lock in {mins}:{secs}</span>
            <Link to="/portal/admin" className="rounded bg-white/15 px-2.5 py-1 hover:bg-white/25">
              Exit to App
            </Link>
            <button
              type="button"
              onClick={() => void handleLock()}
              className="inline-flex items-center gap-1 rounded bg-slate-950 px-2.5 py-1 font-medium text-white hover:bg-slate-800"
            >
              <Lock className="h-3.5 w-3.5" />
              Lock
            </button>
          </div>
        </div>
      </div>

      <div className="mx-auto max-w-7xl px-4 py-6">
        <div className="mb-6 flex flex-wrap gap-1.5 border-b border-slate-200 pb-3">
          {tabs.map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold transition-colors ${
                activeTab === tab.key
                  ? 'bg-slate-900 text-white'
                  : 'bg-white text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div>
          {activeTab === 'health' && <HealthTab />}
          {activeTab === 'config' && <ConfigTab />}
          {activeTab === 'flags' && <FlagsTab />}
          {activeTab === 'api-tester' && <ApiTesterTab />}
          {activeTab === 'sandbox' && <SandboxTab />}
          {activeTab === 'jobs' && <JobsTab />}
          {activeTab === 'ai-runs' && <AiRunsTab />}
          {activeTab === 'audit' && <AuditTab />}
          {activeTab === 'mocks' && __MOCKS_ENABLED__ && LazyClientMocksTab && (
            <Suspense fallback={<div className="text-sm text-slate-500">Loading mocks...</div>}>
              <LazyClientMocksTab />
            </Suspense>
          )}
        </div>
      </div>
    </div>
  );
}
