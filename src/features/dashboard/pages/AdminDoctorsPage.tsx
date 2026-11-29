import React, { useEffect, useState } from 'react';
import { Plus, Stethoscope, CheckCircle2 } from 'lucide-react';
import { apiClient } from '@/core/api/api-client';
import { useDevStore } from '@/dev/dev-store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { DoctorProfile, Specialty } from '@/features/clinic/mocks/clinic.data';

const AdminDoctorsPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [showAdd, setShowAdd] = useState(false);

  const [fullName, setFullName] = useState('');
  const [specialtyId, setSpecialtyId] = useState('spec_internal');
  const [titleAr, setTitleAr] = useState('استشاري');
  const [fee, setFee] = useState('400');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  useEffect(() => {
    clinicApi.getDoctors().then(setDoctors).catch(() => {});
    clinicApi.getSpecialties().then(setSpecialties).catch(() => {});
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const spec = specialties.find((s) => s.specialty_id === specialtyId);
    try {
      const created = await apiClient.post<DoctorProfile>('/api/admin/doctors', {
        full_name: fullName,
        specialty: spec?.name_ar ?? 'الباطنة العامة',
        specialty_id: specialtyId,
        title_ar: titleAr,
        consultation_fee: Number(fee) || 350,
      });
      setDoctors((prev) => [created, ...prev]);
    } catch {
      const localDoc: DoctorProfile = {
        doctor_id: `doc_${Date.now()}`,
        full_name: fullName,
        full_name_en: fullName,
        specialty: spec?.name_ar ?? 'الباطنة العامة',
        specialty_id: specialtyId,
        branch_id: 'branch_cairo',
        title_ar: titleAr,
        title_en: 'Specialist',
        bio_ar: '',
        bio_en: '',
        qualifications_ar: '',
        experience_years: 5,
        consultation_fee: Number(fee) || 350,
        languages: ['ar'],
        rating_avg: 5.0,
        rating_count: 0,
        is_accepting_bookings: true,
        next_available_slot: 'غداً • ١٠:٠٠ ص',
        working_days_ar: 'السبت – الأربعاء',
      };
      setDoctors((prev) => [localDoc, ...prev]);
    }
    setFullName('');
    setShowAdd(false);
    setSavedMsg(isAr ? 'تمت إضافة الطبيب بنجاح' : 'Doctor added successfully');
    setTimeout(() => setSavedMsg(null), 3000);
  };

  return (
    <div className="space-y-6 text-start">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-2xl font-extrabold">{isAr ? 'إدارة الأطباء والتخصصات' : 'Manage Doctors'}</h1>
          <p className="text-xs text-[var(--text-secondary)] mt-1">
            {isAr ? 'إضافة الأطباء وتحديث التخصصات وأسعار الكشف.' : 'Add specialists and configure clinic schedules.'}
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowAdd((p) => !p)}
          className="inline-flex h-10 items-center gap-2 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500"
        >
          <Plus className="h-4 w-4" />
          <span>{isAr ? 'إضافة طبيب جديد' : 'Add Doctor'}</span>
        </button>
      </div>

      {savedMsg && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-emerald-300">
          <CheckCircle2 className="h-4 w-4" />
          <span>{savedMsg}</span>
        </div>
      )}

      {showAdd && (
        <form onSubmit={handleCreate} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 items-end">
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'اسم الطبيب' : 'Doctor Name'}</label>
            <input
              required
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              placeholder="د. ..."
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'التخصص' : 'Specialty'}</label>
            <select
              value={specialtyId}
              onChange={(e) => setSpecialtyId(e.target.value)}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
            >
              {specialties.map((s) => (
                <option key={s.specialty_id} value={s.specialty_id}>
                  {isAr ? s.name_ar : s.name_en}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs font-semibold mb-1">{isAr ? 'المسمى الوظيفي' : 'Title'}</label>
            <input
              value={titleAr}
              onChange={(e) => setTitleAr(e.target.value)}
              className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
            />
          </div>
          <div className="flex gap-2">
            <div className="flex-1">
              <label className="block text-xs font-semibold mb-1">{isAr ? 'سعر الكشف' : 'Fee'}</label>
              <input
                type="number"
                value={fee}
                onChange={(e) => setFee(e.target.value)}
                className="h-10 w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-sm"
              />
            </div>
            <button type="submit" className="h-10 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500">
              {isAr ? 'حفظ' : 'Save'}
            </button>
          </div>
        </form>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {doctors.map((doc) => (
          <div key={doc.doctor_id} className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600">
                <Stethoscope className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-bold">{isAr ? doc.full_name : doc.full_name_en}</h2>
                <p className="text-xs text-teal-600">{doc.specialty}</p>
                <p className="text-[11px] text-[var(--text-muted)]">{doc.working_days_ar}</p>
              </div>
            </div>
            <div className="text-end">
              <p className="text-sm font-extrabold">{doc.consultation_fee} {isAr ? 'ج.م' : 'EGP'}</p>
              <span className="text-[11px] font-semibold text-emerald-600">{isAr ? 'متاح للحجز' : 'Active'}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

export default AdminDoctorsPage;
