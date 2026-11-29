import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  Search,
  Calendar,
  Stethoscope,
  ShieldCheck,
  Volume2,
  Clock,
  Star,
  MapPin,
  ArrowLeft,
  ArrowRight,
  HeartPulse,
  Activity,
  Wind,
  Baby,
  FlaskConical,
  CheckCircle2,
  Phone,
} from 'lucide-react';
import { useDevStore } from '@/dev/dev-store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ClinicBranch, DoctorProfile, Specialty } from '@/features/clinic/mocks/clinic.data';

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  Stethoscope,
  HeartPulse,
  Activity,
  Wind,
  Baby,
  FlaskConical,
};

const LandingPage: React.FC = () => {
  const { language } = useDevStore();
  const isAr = language === 'ar';
  const navigate = useNavigate();

  const [query, setQuery] = useState('');
  const [specialties, setSpecialties] = useState<Specialty[]>([]);
  const [doctors, setDoctors] = useState<DoctorProfile[]>([]);
  const [branches, setBranches] = useState<ClinicBranch[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    Promise.all([
      clinicApi.getSpecialties().then(setSpecialties).catch(() => {}),
      clinicApi.getDoctors().then(setDoctors).catch(() => {}),
      clinicApi.getBranches().then(setBranches).catch(() => {}),
    ]).finally(() => setLoading(false));
  }, []);

  const handleHeroSearch = (e: React.FormEvent) => {
    e.preventDefault();
    navigate(query.trim() ? `/doctors?q=${encodeURIComponent(query.trim())}` : '/doctors');
  };

  return (
    <div className="space-y-16 pb-8">
      {/* 1. Hero Section */}
      <section className="relative overflow-hidden border-b border-[var(--border-default)] bg-gradient-to-b from-teal-500/10 via-[var(--surface-page)] to-[var(--surface-page)]">
        <div className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 py-12 sm:py-20 grid lg:grid-cols-12 gap-10 items-center text-start">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 rounded-full border border-teal-500/30 bg-teal-500/10 px-3.5 py-1.5 text-xs font-bold text-teal-800 dark:text-teal-300">
              <ShieldCheck className="h-4 w-4" />
              <span>
                {isAr
                  ? 'رعاية طبية موثوقة • مراجعة واعتماد الأطباء ١٠٠٪'
                  : 'Trusted Clinical Care • 100% Doctor-Verified'}
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[var(--text-primary)] leading-[1.2]">
              {isAr
                ? 'صحتك في أيدٍ أمينة.. احجز مع نخبة الاستشاريين بسهولة'
                : 'Your Health in Trusted Hands.. Book Senior Specialists Effortlessly'}
            </h1>

            <p className="text-sm sm:text-base text-[var(--text-secondary)] max-w-2xl leading-relaxed">
              {isAr
                ? 'عيادة ميدأسيست التخصصية تجمع بين الخبرة الطبية المعتمدة والتقنيات المساعدة الذكية لشرح تحاليلك، تذكيرك بأدويتك، ومتابعة حالتك بعد الزيارة.'
                : 'MedAssist Specialty Clinic combines experienced consultants with doctor-supervised tools to explain your labs, remind your medications, and follow up after every visit.'}
            </p>

            {/* Quick Search Bar */}
            <form
              onSubmit={handleHeroSearch}
              className="flex flex-col sm:flex-row gap-2.5 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-2 shadow-md max-w-xl"
            >
              <div className="relative flex-1 flex items-center">
                <Search className="h-4 w-4 text-[var(--text-muted)] absolute start-3.5 pointer-events-none" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder={isAr ? 'ابحث باسم الطبيب أو التخصص...' : 'Search by doctor name or specialty...'}
                  className="h-11 w-full bg-transparent ps-10 pe-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 text-sm font-bold text-white hover:bg-teal-500 active:scale-[0.98] transition focus-ring"
              >
                <span>{isAr ? 'ابحث عن طبيب' : 'Find a Doctor'}</span>
              </button>
            </form>

            {/* Quick Specialty Chips */}
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold text-[var(--text-muted)]">
                {isAr ? 'تخصصات شائعة:' : 'Popular:'}
              </span>
              {specialties.slice(0, 4).map((s) => (
                <Link
                  key={s.specialty_id}
                  to={`/doctors?specialty=${s.specialty_id}`}
                  className="rounded-full border border-[var(--border-default)] bg-[var(--surface-card)] px-3 py-1 text-[11px] font-semibold text-[var(--text-secondary)] hover:border-teal-500 hover:text-teal-700 dark:hover:text-teal-300 transition"
                >
                  {isAr ? s.name_ar : s.name_en}
                </Link>
              ))}
            </div>

            {/* Quick Stats */}
            <div className="grid grid-cols-3 gap-4 pt-2 max-w-lg">
              <div>
                <p className="text-2xl font-extrabold text-teal-600 dark:text-teal-400 tabular-nums">+15</p>
                <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'عاماً من الخبرة' : 'Years Experience'}</p>
              </div>
              <div>
                <p className="text-2xl font-extrabold text-teal-600 dark:text-teal-400 tabular-nums">6</p>
                <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'تخصصات دقيقة' : 'Medical Specialties'}</p>
              </div>
              <div>
                <p className="text-2xl font-extrabold text-teal-600 dark:text-teal-400 tabular-nums">3</p>
                <p className="text-xs text-[var(--text-secondary)]">{isAr ? 'فروع في مصر' : 'Branches in Egypt'}</p>
              </div>
            </div>
          </div>

          {/* Right Clinical Trust Card */}
          <div className="lg:col-span-5">
            <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-lg space-y-5">
              <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-4">
                <div>
                  <h2 className="text-base font-bold text-[var(--text-primary)]">
                    {isAr ? 'خدمات العيادة الرقمية' : 'Digital Clinic Services'}
                  </h2>
                  <p className="text-xs text-[var(--text-muted)]">
                    {isAr ? 'مصممة لراحة المريض وسرعة التشخيص' : 'Built for patient comfort & clarity'}
                  </p>
                </div>
                <span className="rounded-full bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {isAr ? 'متاح الآن' : 'Available'}
                </span>
              </div>

              <div className="space-y-3.5 text-start">
                <div className="flex items-start gap-3 rounded-xl bg-[var(--surface-subtle)] p-3.5">
                  <Calendar className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? 'حجز فوري أو باللغة الطبيعية' : 'Instant or Guided Booking'}
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {isAr ? 'اختر الطبيب والموعد المناسب أو اكتب طلبك ليقترح النظام أقرب المواعيد.' : 'Pick your doctor directly or describe when you prefer to visit.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl bg-[var(--surface-subtle)] p-3.5">
                  <Volume2 className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? 'استمع لملفك الطبي بالعربية' : 'Listen to Your Record in Arabic'}
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {isAr ? 'ملخصات مبسطة ومعتمدة من الطبيب مع قراءة صوتية واضحة ونص متزامن.' : 'Doctor-approved plain summaries with natural Arabic audio narration.'}
                    </p>
                  </div>
                </div>

                <div className="flex items-start gap-3 rounded-xl bg-[var(--surface-subtle)] p-3.5">
                  <ShieldCheck className="h-5 w-5 text-teal-600 shrink-0 mt-0.5" />
                  <div>
                    <h3 className="text-xs font-bold text-[var(--text-primary)]">
                      {isAr ? 'تحاليلك مشروحة وموثقة' : 'Verified Visual Lab Explanations'}
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)] mt-0.5">
                      {isAr ? 'رسوم توضيحية لنطاق التحاليل المعتمدة من الطبيب دون أي تخمين.' : 'Accessible reference-range charts approved by your physician.'}
                    </p>
                  </div>
                </div>
              </div>

              <div className="pt-2 flex gap-2.5">
                <Link
                  to="/register"
                  className="flex-1 inline-flex h-11 items-center justify-center rounded-xl bg-teal-600 text-xs font-bold text-white hover:bg-teal-500 transition"
                >
                  {isAr ? 'إنشاء ملف مريض' : 'Create Patient Account'}
                </Link>
                <Link
                  to="/doctors"
                  className="flex-1 inline-flex h-11 items-center justify-center rounded-xl border border-[var(--border-default)] text-xs font-bold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition"
                >
                  {isAr ? 'تصفح الأطباء' : 'Browse Doctors'}
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 2. Specialties Section */}
      <section className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 space-y-6 text-start">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold text-[var(--text-primary)]">
              {isAr ? 'التخصصات الطبية بالعيادة' : 'Medical Specialties'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {isAr ? 'عيادات تخصصية مجهزة بأحدث معايير الرعاية السريرية' : 'Specialized clinics equipped with modern clinical standards'}
            </p>
          </div>
          <Link to="/specialties" className="inline-flex items-center gap-1 text-xs font-bold text-teal-600 hover:underline">
            <span>{isAr ? 'عرض الكل' : 'View All'}</span>
            {isAr ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
          </Link>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {loading
            ? [1, 2, 3].map((i) => (
                <div key={i} className="h-44 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
              ))
            : specialties.map((spec) => {
            const Icon = ICON_MAP[spec.icon_name] ?? Stethoscope;
            return (
              <Link
                key={spec.specialty_id}
                to={`/doctors?specialty=${spec.specialty_id}`}
                className="group rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 hover:border-teal-500/60 hover:shadow-md transition flex flex-col justify-between gap-4"
              >
                <div className="space-y-3">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400 group-hover:bg-teal-600 group-hover:text-white transition">
                    <Icon className="h-6 w-6" />
                  </div>
                  <h3 className="text-base font-bold text-[var(--text-primary)]">
                    {isAr ? spec.name_ar : spec.name_en}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                    {isAr ? spec.description_ar : spec.description_en}
                  </p>
                </div>
                <span className="text-xs font-bold text-teal-600 dark:text-teal-400 inline-flex items-center gap-1">
                  {isAr ? 'استكشف أطباء التخصص' : 'Explore Doctors'}
                  {isAr ? <ArrowLeft className="h-3.5 w-3.5" /> : <ArrowRight className="h-3.5 w-3.5" />}
                </span>
              </Link>
            );
          })}
        </div>
      </section>

      {/* 3. Featured Doctors Section */}
      <section className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 space-y-6 text-start">
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-extrabold text-[var(--text-primary)]">
              {isAr ? 'نخبة أطباء ميدأسيست' : 'Featured Clinic Doctors'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {isAr ? 'احجز موعدك مباشرة مع الطبيب المناسب لحالتك' : 'Book directly with the specialist that fits your needs'}
            </p>
          </div>
          <Link to="/doctors" className="inline-flex items-center gap-1 text-xs font-bold text-teal-600 hover:underline">
            <span>{isAr ? 'دليل الأطباء الكامل' : 'All Doctors'}</span>
            {isAr ? <ArrowLeft className="h-4 w-4" /> : <ArrowRight className="h-4 w-4" />}
          </Link>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
          {loading
            ? [1, 2, 3].map((i) => (
                <div key={i} className="h-60 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] animate-pulse" />
              ))
            : doctors.slice(0, 3).map((doc) => (
            <div
              key={doc.doctor_id}
              className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 flex flex-col justify-between gap-4 hover:shadow-md transition"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gradient-to-br from-teal-600 to-emerald-500 text-white font-bold text-lg shrink-0">
                      {doc.full_name.replace('د. ', '').charAt(0)}
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-[var(--text-primary)]">
                        {isAr ? doc.full_name : doc.full_name_en}
                      </h3>
                      <p className="text-xs font-semibold text-teal-600 dark:text-teal-400">
                        {doc.specialty}
                      </p>
                    </div>
                  </div>
                  <div className="inline-flex items-center gap-1 rounded-lg bg-amber-500/10 px-2 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                    <Star className="h-3.5 w-3.5 fill-current" />
                    <span>{doc.rating_avg}</span>
                  </div>
                </div>

                <p className="text-xs text-[var(--text-secondary)] line-clamp-2 leading-relaxed">
                  {isAr ? doc.bio_ar : doc.bio_en}
                </p>

                <div className="flex flex-wrap gap-2 text-[11px] text-[var(--text-muted)]">
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-1">
                    <Clock className="h-3 w-3 text-teal-600" />
                    {doc.next_available_slot}
                  </span>
                  <span className="inline-flex items-center gap-1 rounded-md bg-[var(--surface-subtle)] px-2 py-1">
                    {isAr ? `الكشف: ${doc.consultation_fee} ج.م` : `Fee: ${doc.consultation_fee} EGP`}
                  </span>
                </div>
              </div>

              <div className="pt-3 border-t border-[var(--border-subtle)] flex gap-2">
                <Link
                  to={`/doctors/${doc.doctor_id}`}
                  className="flex-1 inline-flex h-10 items-center justify-center rounded-xl border border-[var(--border-default)] text-xs font-semibold text-[var(--text-primary)] hover:bg-[var(--surface-subtle)] transition"
                >
                  {isAr ? 'عرض الملف' : 'View Profile'}
                </Link>
                <Link
                  to={`/appointments/book?doctor=${doc.doctor_id}`}
                  className="flex-1 inline-flex h-10 items-center justify-center rounded-xl bg-teal-600 text-xs font-bold text-white hover:bg-teal-500 transition"
                >
                  {isAr ? 'احجز الآن' : 'Book Now'}
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* 4. How It Works & Branches */}
      <section className="mx-auto max-w-[var(--content-max-width)] px-4 sm:px-6 space-y-8 text-start">
        <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 sm:p-10 space-y-6">
          <div className="max-w-xl">
            <h2 className="text-2xl font-extrabold text-[var(--text-primary)]">
              {isAr ? 'فروع عيادة ميدأسيست' : 'Our Clinic Branches'}
            </h2>
            <p className="text-sm text-[var(--text-secondary)] mt-1">
              {isAr ? 'نخدمكم في 3 فروع رئيسية بمواعيد مرنة طوال الأسبوع' : 'Serving you across 3 major locations with flexible hours'}
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
            {branches.map((br) => (
              <div key={br.branch_id} className="rounded-2xl bg-[var(--surface-subtle)] p-4 space-y-2.5">
                <div className="flex items-center gap-2 font-bold text-sm text-[var(--text-primary)]">
                  <MapPin className="h-4 w-4 text-teal-600 shrink-0" />
                  <span>{isAr ? br.name_ar : br.name_en}</span>
                </div>
                <p className="text-xs text-[var(--text-secondary)]">{isAr ? br.address_ar : br.address_en}</p>
                <p className="text-xs text-[var(--text-muted)] flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{isAr ? br.working_hours_ar : br.working_hours_en}</span>
                </p>
                <p className="text-xs font-semibold text-teal-700 dark:text-teal-300 flex items-center gap-1.5">
                  <Phone className="h-3.5 w-3.5" />
                  <bdi dir="ltr" className="font-mono">{br.phone}</bdi>
                </p>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-[var(--border-default)]">
            <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
              <CheckCircle2 className="h-4 w-4 text-emerald-600" />
              <span>{isAr ? 'إمكانية إرسال الأعراض قبل الزيارة لتوفير وقت الكشف' : 'Pre-visit symptom intake saves consultation time'}</span>
            </div>
            <Link to="/contact" className="text-xs font-bold text-teal-600 hover:underline">
              {isAr ? 'تواصل معنا أو اطلب استفساراً' : 'Contact Us'}
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
};

export default LandingPage;
