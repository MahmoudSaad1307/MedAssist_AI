import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Stethoscope, Users, Layers } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { getErrorMessage } from '@/core/api/error-messages';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { DoctorProfile, Specialty } from '@/features/clinic/mocks/clinic.data';

const SearchResultsPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQ = searchParams.get('q') ?? '';
  const [query, setQuery] = useState(initialQ);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [patients, setPatients] = useState<Array<{ patient_id: string; full_name: string; phone?: string }>>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    setErrorMsg(null);
    clinicApi
      .globalSearch(initialQ)
      .then((res) => {
        setDoctors(res.doctors);
        setSpecialties(res.specialties);
        setPatients(res.patients);
      })
      .catch((err) => setErrorMsg(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [initialQ]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setSearchParams(query.trim() ? { q: query.trim() } : {});
  };

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-8 space-y-8 text-start">
      <div className="space-y-3">
        <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'البحث الشامل في العيادة' : 'Global Clinic Search'}
        </h1>
        <form onSubmit={handleSubmit} className="flex gap-2">
          <div className="relative flex-1 flex items-center">
            <Search className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={isAr ? 'ابحث عن طبيب، تخصص، أو خدمة طبية...' : 'Search doctors, specialties, or records...'}
              className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-card)] ps-10 pe-3 text-sm focus:border-teal-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            className="h-11 rounded-xl bg-teal-600 px-5 text-sm font-bold text-white hover:bg-teal-500"
          >
            {isAr ? 'بحث' : 'Search'}
          </button>
        </form>
      </div>

      {errorMsg && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {errorMsg}
        </div>
      )}

      {loading && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="h-20 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
          <div className="h-20 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
        </div>
      )}

      {/* Doctors Results */}
      <section className="space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Stethoscope className="h-4 w-4 text-teal-600" />
          <span>{isAr ? `الأطباء (${doctors.length})` : `Doctors (${doctors.length})`}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {doctors.map((d) => (
            <Link
              key={d.doctor_id}
              to={`/doctors/${d.doctor_id}`}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 hover:border-teal-500/60 transition flex items-center justify-between"
            >
              <div>
                <p className="font-bold text-sm">{isAr ? d.full_name : d.full_name_en}</p>
                <p className="text-xs text-teal-600">{d.specialty}</p>
              </div>
              <span className="text-xs font-semibold text-[var(--text-muted)]">{d.next_available_slot}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Specialties Results */}
      <section className="space-y-3">
        <h2 className="text-base font-bold flex items-center gap-2">
          <Layers className="h-4 w-4 text-teal-600" />
          <span>{isAr ? `التخصصات (${specialties.length})` : `Specialties (${specialties.length})`}</span>
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {specialties.map((s) => (
            <Link
              key={s.specialty_id}
              to={`/doctors?specialty=${s.specialty_id}`}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 hover:border-teal-500/60 transition"
            >
              <p className="font-bold text-sm">{isAr ? s.name_ar : s.name_en}</p>
              <p className="text-xs text-[var(--text-secondary)] mt-1 line-clamp-1">
                {isAr ? s.description_ar : s.description_en}
              </p>
            </Link>
          ))}
        </div>
      </section>

      {/* Patients Results (Only visible when logged in as doctor/admin) */}
      {patients.length > 0 && (
        <section className="space-y-3">
          <h2 className="text-base font-bold flex items-center gap-2">
            <Users className="h-4 w-4 text-teal-600" />
            <span>{isAr ? `سجلات المرضى (${patients.length})` : `Patients (${patients.length})`}</span>
          </h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {patients.map((p) => (
              <Link
                key={p.patient_id}
                to={`/patients/${p.patient_id}`}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 hover:border-teal-500/60 transition"
              >
                <p className="font-bold text-sm">{p.full_name}</p>
                <p className="text-xs text-[var(--text-muted)] font-mono">{p.patient_id}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
};

export default SearchResultsPage;
