import React, { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Search, Star, Clock, MapPin, Calendar, Award } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ClinicBranch, DoctorProfile, Specialty } from '@/features/clinic/mocks/clinic.data';

const DoctorsDirectoryPage: React.FC = () => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const [searchParams, setSearchParams] = useSearchParams();

  const [q, setQ] = useState(searchParams.get('q') ?? '');
  const [specialtyId, setSpecialtyId] = useState(searchParams.get('specialty') ?? '');
  const [branchId, setBranchId] = useState(searchParams.get('branch') ?? '');
  const [sortBy, setSortBy] = useState<'rating' | 'fee_asc' | 'experience'>('rating');

  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [branches, setBranches] = useState<ClinicBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    clinicApi.getSpecialties().then(setSpecialties).catch(() => {});
    clinicApi.getBranches().then(setBranches).catch(() => {});
  }, []);

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    clinicApi
      .getDoctors({
        specialty_id: specialtyId || undefined,
        branch_id: branchId || undefined,
        q: q || undefined,
      })
      .then(setDoctors)
      .catch(() => setLoadError(isAr ? 'تعذر تحميل قائمة الأطباء.' : 'Unable to load doctors directory.'))
      .finally(() => setLoading(false));
  }, [specialtyId, branchId, q, isAr]);

  const handleSpecialtyChange = (val: string) => {
    setSpecialtyId(val);
    const next = new URLSearchParams(searchParams);
    if (val) next.set('specialty', val);
    else next.delete('specialty');
    setSearchParams(next);
  };

  const sortedDoctors = [...doctors].sort((a, b) => {
    if (sortBy === 'fee_asc') return a.consultation_fee - b.consultation_fee;
    if (sortBy === 'experience') return b.experience_years - a.experience_years;
    return b.rating_avg - a.rating_avg;
  });

  const hasFilters = Boolean(q.trim() || specialtyId || branchId);

  const clearFilters = () => {
    setQ('');
    setSpecialtyId('');
    setBranchId('');
    setSearchParams({});
  };

  return (
    <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-10 space-y-8 text-start">
      <div className="space-y-2 border-b border-[var(--border-default)] pb-6">
        <h1 className="text-3xl font-extrabold text-[var(--text-primary)]">
          {isAr ? 'دليل أطباء عيادة ميدأسيست' : 'Clinic Doctors Directory'}
        </h1>
        <p className="text-sm text-[var(--text-secondary)]">
          {isAr
            ? 'ابحث عن الطبيب المناسب حسب التخصص أو الفرع واحجز موعدك مباشرة.'
            : 'Filter by specialty or branch and book your consultation directly.'}
        </p>
      </div>

      {/* Filters Bar */}
      <div className="space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4">
        <div className="md:col-span-4 relative flex items-center">
          <Search className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
          <input
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={isAr ? 'ابحث باسم الطبيب أو التخصص...' : 'Search by name or specialty...'}
            className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] ps-10 pe-3 text-sm focus:border-teal-500 focus:outline-none"
          />
        </div>

        <div className="md:col-span-3">
          <select
            value={specialtyId}
            onChange={(e) => handleSpecialtyChange(e.target.value)}
            className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm focus:border-teal-500 focus:outline-none"
            aria-label={isAr ? 'تصفية حسب التخصص' : 'Filter by specialty'}
          >
            <option value="">{isAr ? 'جميع التخصصات' : 'All Specialties'}</option>
            {specialties.map((s) => (
              <option key={s.specialty_id} value={s.specialty_id}>
                {isAr ? s.name_ar : s.name_en}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-3">
          <select
            value={branchId}
            onChange={(e) => setBranchId(e.target.value)}
            className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm focus:border-teal-500 focus:outline-none"
            aria-label={isAr ? 'تصفية حسب الفرع' : 'Filter by branch'}
          >
            <option value="">{isAr ? 'جميع الفروع' : 'All Branches'}</option>
            {branches.map((b) => (
              <option key={b.branch_id} value={b.branch_id}>
                {isAr ? b.city_ar : b.city_en}
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-2">
          <select
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value as typeof sortBy)}
            className="h-11 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm focus:border-teal-500 focus:outline-none"
            aria-label={isAr ? 'ترتيب النتائج' : 'Sort results'}
          >
            <option value="rating">{isAr ? 'الأعلى تقييماً' : 'Top Rated'}</option>
            <option value="fee_asc">{isAr ? 'الأقل سعراً' : 'Lowest Fee'}</option>
            <option value="experience">{isAr ? 'الأكثر خبرة' : 'Most Experienced'}</option>
          </select>
        </div>
      </div>

      <div className="flex items-center justify-between text-xs text-[var(--text-secondary)] px-1">
        <span>
          {loading
            ? isAr
              ? 'جاري البحث عن الأطباء...'
              : 'Loading doctors...'
            : isAr
            ? `تم العثور على ${sortedDoctors.length} أطباء`
            : `${sortedDoctors.length} doctors found`}
        </span>
        {hasFilters && (
          <button
            type="button"
            onClick={clearFilters}
            className="font-bold text-teal-600 hover:underline"
          >
            {isAr ? 'مسح الفلاتر' : 'Clear Filters'}
          </button>
        )}
      </div>
      </div>

      {/* Results */}
      {loadError && (
        <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs font-semibold text-rose-700 dark:text-rose-300">
          {loadError}
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-64 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
          ))}
        </div>
      ) : sortedDoctors.length === 0 ? (
        <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-10 text-center space-y-3">
          <p className="text-base font-bold">{isAr ? 'لم يتم العثور على أطباء مطابقين' : 'No matching doctors found'}</p>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr ? 'جرب تغيير التخصص أو البحث بكلمة أخرى.' : 'Try adjusting your specialty or search filter.'}
          </p>
          {hasFilters && (
            <button
              type="button"
              onClick={clearFilters}
              className="rounded-xl bg-teal-600 px-4 py-2 text-xs font-bold text-white hover:bg-teal-500"
            >
              {isAr ? 'عرض جميع الأطباء' : 'Show All Doctors'}
            </button>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {sortedDoctors.map((doc) => {
            const branch = branches.find((b) => b.branch_id === doc.branch_id);
            return (
              <article
                key={doc.doctor_id}
                className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 flex flex-col justify-between gap-4 hover:border-teal-500/50 hover:shadow-md transition"
              >
                <div className="space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-500 text-white font-bold text-lg shrink-0">
                        {doc.full_name.replace('د. ', '').charAt(0)}
                      </div>
                      <div>
                        <h2 className="text-base font-bold text-[var(--text-primary)]">
                          {isAr ? doc.full_name : doc.full_name_en}
                        </h2>
                        <p className="text-xs font-semibold text-teal-600 dark:text-teal-400">
                          {isAr ? doc.title_ar : doc.title_en}
                        </p>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                      <Star className="h-3.5 w-3.5 fill-current" />
                      {doc.rating_avg}
                    </span>
                  </div>

                  <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                    {isAr ? doc.bio_ar : doc.bio_en}
                  </p>

                  <div className="space-y-1.5 text-[11px] text-[var(--text-secondary)]">
                    <div className="flex items-center gap-1.5">
                      <Award className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                      <span>{isAr ? `${doc.experience_years} سنة خبرة • ${doc.qualifications_ar}` : `${doc.experience_years} yrs exp`}</span>
                    </div>
                    {branch && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                        <span>{isAr ? branch.name_ar : branch.name_en}</span>
                      </div>
                    )}
                    <div className="flex items-center gap-1.5">
                      <Clock className="h-3.5 w-3.5 text-teal-600 shrink-0" />
                      <span>{isAr ? `أقرب موعد: ${doc.next_available_slot}` : `Next slot: ${doc.next_available_slot}`}</span>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-[var(--border-subtle)] flex items-center justify-between gap-2">
                  <div className="text-xs">
                    <span className="text-[var(--text-secondary)]">{isAr ? 'الكشف:' : 'Fee:'} </span>
                    <span className="font-extrabold text-[var(--text-primary)]">{doc.consultation_fee} {isAr ? 'ج.م' : 'EGP'}</span>
                  </div>
                  <div className="flex gap-2">
                    <Link
                      to={`/doctors/${doc.doctor_id}`}
                      className="inline-flex h-9 items-center rounded-xl border border-[var(--border-default)] px-3 text-xs font-semibold hover:bg-[var(--surface-subtle)]"
                    >
                      {isAr ? 'الملف' : 'Profile'}
                    </Link>
                    <Link
                      to={`/appointments/book?doctor=${doc.doctor_id}`}
                      className="inline-flex h-9 items-center gap-1.5 rounded-xl bg-teal-600 px-3.5 text-xs font-bold text-white hover:bg-teal-500"
                    >
                      <Calendar className="h-3.5 w-3.5" />
                      <span>{isAr ? 'احجز' : 'Book'}</span>
                    </Link>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default DoctorsDirectoryPage;
