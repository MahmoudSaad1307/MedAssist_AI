import React, { useEffect, useState } from 'react';
import { ClipboardList, Stethoscope, FlaskConical, Pill, AlertTriangle } from 'lucide-react';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import { getErrorMessage } from '@/core/api/error-messages';
import type { TimelineEvent } from '@/features/clinic/mocks/clinic.data';

const PatientTimelinePage: React.FC = () => {
  const { user } = useAuthStore();
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const patientId = user?.patient_id ?? '';

  const [filter, setFilter] = useState<'all' | 'visit' | 'lab' | 'medication'>('all');
  const [events, setEvents] = useState<TimelineEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!patientId) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    clinicApi
      .getPatientTimeline(patientId, filter)
      .then(setEvents)
      .catch((err) => setErrorMsg(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [patientId, filter]);

  const iconFor = (type: TimelineEvent['type']) => {
    if (type === 'lab') return FlaskConical;
    if (type === 'medication') return Pill;
    if (type === 'alert') return AlertTriangle;
    return Stethoscope;
  };

  return (
    <div className="max-w-4xl space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-extrabold flex items-center gap-2">
            <ClipboardList className="h-6 w-6 text-teal-600" />
            <span>{isAr ? 'الخط الزمني الصحي التفاعلي' : 'Interactive Health Timeline'}</span>
          </h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {isAr
              ? 'استعرض الزيارات، التحاليل المعتمدة، والأدوية بترتيب زمني واضح.'
              : 'Explore visits, validated labs, and medications chronologically.'}
          </p>
        </div>

        <div className="flex flex-wrap gap-1.5" role="group" aria-label={isAr ? 'تصفية الأحداث' : 'Filter events'}>
          {[
            { id: 'all', label: isAr ? 'الكل' : 'All' },
            { id: 'visit', label: isAr ? 'الزيارات' : 'Visits' },
            { id: 'lab', label: isAr ? 'التحاليل' : 'Labs' },
            { id: 'medication', label: isAr ? 'الأدوية' : 'Medications' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setFilter(tab.id as typeof filter)}
              className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                filter === tab.id ? 'bg-teal-600 text-white' : 'border border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-24 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
          <div className="h-24 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
        </div>
      ) : events.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-8 text-center text-xs text-[var(--text-secondary)]">
          {isAr ? 'لا توجد أحداث مسجلة ضمن هذا التصنيف.' : 'No events recorded under this filter.'}
        </div>
      ) : (
        <ol className="relative border-s-2 border-teal-500/30 ms-4 space-y-6">
        {events.map((ev) => {
          const Icon = iconFor(ev.type);
          return (
            <li key={ev.event_id} className="ms-6 relative">
              <span className="absolute -start-[37px] flex h-8 w-8 items-center justify-center rounded-full bg-teal-600 text-white ring-4 ring-[var(--surface-page)]">
                <Icon className="h-4 w-4" />
              </span>
              <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-sm font-bold text-[var(--text-primary)]">{ev.title_ar}</h2>
                  <time className="text-[11px] font-mono text-[var(--text-muted)]">
                    {new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', {
                      dateStyle: 'medium',
                      timeZone: 'Africa/Cairo',
                    }).format(new Date(ev.timestamp))}
                  </time>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{ev.summary_ar}</p>
              </div>
            </li>
          );
        })}
      </ol>
      )}
    </div>
  );
};

export default PatientTimelinePage;
