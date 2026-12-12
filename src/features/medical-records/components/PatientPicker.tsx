import { useId } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePatientsList } from '@/features/patients/api/patients.queries';
import { Button } from '@/shared/ui/Button';

/**
 * Lets a doctor or admin choose which patient's documents the screen works on.
 * The choice lives in the `?patient=<id>` URL parameter, which `useActivePatientId` already reads,
 * so links stay shareable and no extra state is needed. Patients never see it: they only have their own record.
 */
export function PatientPicker() {
  const user = useAuthStore((state) => state.user);
  if (user?.role !== 'doctor' && user?.role !== 'admin') return null;
  return <PatientPickerField />;
}

function PatientPickerField() {
  const { t } = useTranslation('medicalRecordsDocs');
  const [searchParams, setSearchParams] = useSearchParams();
  const selectId = useId();
  const helpId = useId();
  const query = usePatientsList({ limit: 100 });

  const selected = searchParams.get('patient')?.trim() ?? '';
  const patients = query.data?.items ?? [];

  const choose = (patientId: string) => {
    const next = new URLSearchParams(searchParams);
    if (patientId) next.set('patient', patientId);
    else next.delete('patient');
    setSearchParams(next, { replace: true });
  };

  return (
    <section className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4" aria-labelledby={`${selectId}-label`}>
      <label id={`${selectId}-label`} htmlFor={selectId} className="text-sm font-semibold text-[var(--text-primary)]">
        {t('patientPicker.label')}
      </label>
      <p id={helpId} className="mt-1 text-xs text-[var(--text-secondary)]">{t('patientPicker.help')}</p>

      {query.isPending && (
        <p role="status" aria-live="polite" className="mt-3 text-sm text-[var(--text-secondary)]">{t('patientPicker.loading')}</p>
      )}

      {query.isError && (
        <div role="alert" className="mt-3 flex flex-wrap items-center gap-3 text-sm text-[var(--text-primary)]">
          <span>{t('patientPicker.error')}</span>
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>{t('patientPicker.retry')}</Button>
        </div>
      )}

      {query.isSuccess && patients.length === 0 && (
        <p className="mt-3 text-sm text-[var(--text-secondary)]">{t('patientPicker.empty')}</p>
      )}

      {query.isSuccess && patients.length > 0 && (
        <select
          id={selectId}
          aria-describedby={helpId}
          value={selected}
          onChange={(event) => choose(event.target.value)}
          className="mt-3 min-h-[44px] w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] px-3 text-sm text-[var(--text-primary)] focus-ring sm:max-w-md"
        >
          <option value="">{t('patientPicker.placeholder')}</option>
          {patients.map((patient) => (
            <option key={patient.patient_id} value={patient.patient_id}>
              {patient.full_name} ({patient.patient_id})
            </option>
          ))}
        </select>
      )}

      {query.isSuccess && patients.length > 0 && !selected && (
        <p role="status" aria-live="polite" className="mt-3 text-xs font-semibold text-[var(--text-secondary)]">{t('patientPicker.required')}</p>
      )}
    </section>
  );
}
