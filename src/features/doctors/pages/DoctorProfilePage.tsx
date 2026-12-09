import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Star, Award, MapPin, Clock, Calendar, MessageSquare, ArrowRight, ArrowLeft, Loader2, Send } from 'lucide-react';
import { apiClient } from '@/core/api/api-client';
import { getErrorMessage } from '@/core/api/error-messages';
import { useAuthStore } from '@/core/auth/auth.store';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import { clinicApi } from '@/features/clinic/api/clinic.api';
import type { ClinicBranch, DoctorProfile, DoctorReview } from '@/features/clinic/mocks/clinic.data';

const DoctorProfilePage: React.FC = () => {
  const { doctorId } = useParams<{ doctorId: string }>();
  const { language } = usePreferencesStore();
  const { user, isAuthenticated } = useAuthStore();
  const isAr = language === 'ar';

  const [doctor, setDoctor] = useState<DoctorProfile | null>(null);
  const [branch, setBranch] = useState<ClinicBranch | null>(null);
  const [loading, setLoading] = useState(true);
  const [newRating, setNewRating] = useState(5);
  const [newComment, setNewComment] = useState('');
  const [submittingReview, setSubmittingReview] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [reviewError, setReviewError] = useState<string | null>(null);

  const handleReviewSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!doctor || !newComment.trim()) return;
    setSubmittingReview(true);
    setReviewError(null);
    const patientName = user?.full_name || (isAr ? 'مريض العيادة' : 'Clinic Patient');
    try {
      const created = await apiClient.post<DoctorReview>(`/api/doctors/${doctor.doctor_id}/reviews`, {
        patient_name: patientName,
        rating: newRating,
        comment: newComment.trim(),
      });
      setDoctor((prev) =>
        prev ? { ...prev, reviews: [created, ...(prev.reviews ?? [])], rating_count: prev.rating_count + 1 } : prev
      );
      setNewComment('');
    } catch (err) {
      setReviewError(getErrorMessage(err));
    } finally {
      setSubmittingReview(false);
    }
  };

  useEffect(() => {
    if (!doctorId) return;
    setLoading(true);
    setErrorMsg(null);
    Promise.all([clinicApi.getDoctor(doctorId), clinicApi.getBranches()])
      .then(([doc, branches]) => {
        setDoctor(doc);
        setBranch(branches.find((b) => b.branch_id === doc.branch_id) ?? null);
      })
      .catch((err) => setErrorMsg(getErrorMessage(err)))
      .finally(() => setLoading(false));
  }, [doctorId]);

  if (loading) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <div className="h-64 rounded-2xl bg-[var(--surface-card)] border border-[var(--border-default)] animate-pulse" />
      </div>
    );
  }

  if (!doctor) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12 text-center space-y-3">
        <p className="text-lg font-bold">{errorMsg || (isAr ? 'الطبيب غير موجود' : 'Doctor not found')}</p>
        <Link to="/doctors" className="text-xs font-bold text-teal-600 hover:underline">
          {isAr ? 'العودة لدليل الأطباء' : 'Back to Doctors Directory'}
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-10 space-y-8 text-start">
      <Link to="/doctors" className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-600 hover:underline">
        {isAr ? <ArrowRight className="h-4 w-4" /> : <ArrowLeft className="h-4 w-4" />}
        <span>{isAr ? 'العودة لدليل الأطباء' : 'Back to Doctors'}</span>
      </Link>

      {/* Main Profile Card */}
      <div className="rounded-3xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 sm:p-8 flex flex-col md:flex-row justify-between gap-6">
        <div className="flex flex-col sm:flex-row items-start gap-5">
          <div className="flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br from-teal-600 to-emerald-500 text-white font-extrabold text-3xl shrink-0">
            {doctor.full_name.replace('د. ', '').charAt(0)}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="text-2xl font-extrabold text-[var(--text-primary)]">
                {isAr ? doctor.full_name : doctor.full_name_en}
              </h1>
              <span className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2.5 py-1 text-xs font-bold text-amber-700 dark:text-amber-300">
                <Star className="h-3.5 w-3.5 fill-current" />
                {doctor.rating_avg} ({doctor.rating_count})
              </span>
            </div>
            <p className="text-sm font-bold text-teal-600 dark:text-teal-400">
              {isAr ? doctor.title_ar : doctor.title_en} • {doctor.specialty}
            </p>
            <p className="text-xs text-[var(--text-secondary)] max-w-xl leading-relaxed">
              {isAr ? doctor.bio_ar : doctor.bio_en}
            </p>
            <div className="flex flex-wrap gap-3 pt-2 text-xs text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <Award className="h-4 w-4 text-teal-600" />
                {doctor.qualifications_ar} ({doctor.experience_years} {isAr ? 'سنة خبرة' : 'yrs'})
              </span>
              {branch && (
                <span className="inline-flex items-center gap-1.5">
                  <MapPin className="h-4 w-4 text-teal-600" />
                  {isAr ? branch.name_ar : branch.name_en}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Booking Box */}
        <div className="md:w-72 shrink-0 rounded-2xl bg-[var(--surface-subtle)] p-5 space-y-4 border border-[var(--border-default)]">
          <div className="flex items-center justify-between">
            <span className="text-xs text-[var(--text-secondary)]">{isAr ? 'سعر الكشف' : 'Consultation Fee'}</span>
            <span className="text-xl font-extrabold text-[var(--text-primary)]">
              {doctor.consultation_fee} {isAr ? 'ج.م' : 'EGP'}
            </span>
          </div>
          <div className="text-xs space-y-1.5 text-[var(--text-secondary)]">
            <p className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-teal-600" />
              <span>{isAr ? `أيام العمل: ${doctor.working_days_ar}` : `Days: ${doctor.working_days_ar}`}</span>
            </p>
            <p className="font-semibold text-teal-700 dark:text-teal-300">
              {isAr ? `أقرب موعد متاح: ${doctor.next_available_slot}` : `Next available: ${doctor.next_available_slot}`}
            </p>
          </div>
          <Link
            to={`/appointments/book?doctor=${doctor.doctor_id}`}
            className="inline-flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-teal-600 text-sm font-bold text-white hover:bg-teal-500 transition"
          >
            <Calendar className="h-4 w-4" />
            <span>{isAr ? 'احجز موعداً الآن' : 'Book Appointment'}</span>
          </Link>
        </div>
      </div>

      {/* Patient Reviews */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 space-y-4">
        <h2 className="text-lg font-bold flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-teal-600" />
          <span>{isAr ? 'تقييمات المرضى' : 'Patient Reviews'}</span>
        </h2>

        {!doctor.reviews || doctor.reviews.length === 0 ? (
          <p className="text-xs text-[var(--text-muted)]">
            {isAr ? 'لا توجد تقييمات منشورة بعد.' : 'No reviews published yet.'}
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {doctor.reviews.map((rev) => (
              <div key={rev.review_id} className="rounded-xl bg-[var(--surface-subtle)] p-4 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-[var(--text-primary)]">{rev.patient_name}</span>
                  <span className="inline-flex items-center gap-0.5 text-xs font-bold text-amber-600">
                    <Star className="h-3.5 w-3.5 fill-current" />
                    {rev.rating}
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">{rev.comment}</p>
              </div>
            ))}
          </div>
        )}

        {isAuthenticated && (
          <form onSubmit={handleReviewSubmit} className="pt-4 border-t border-[var(--border-subtle)] space-y-3">
            <h3 className="text-xs font-bold text-[var(--text-primary)]">
              {isAr ? 'أضف تقييمك للطبيب' : 'Add Your Review'}
            </h3>
            <div className="flex items-center gap-2">
              {[1, 2, 3, 4, 5].map((star) => (
                <button
                  key={star}
                  type="button"
                  onClick={() => setNewRating(star)}
                  className={`p-1 rounded ${star <= newRating ? 'text-amber-500' : 'text-[var(--text-muted)]'}`}
                  aria-label={`${star} stars`}
                >
                  <Star className={`h-5 w-5 ${star <= newRating ? 'fill-current' : ''}`} />
                </button>
              ))}
            </div>
            {reviewError && (
              <div role="alert" className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-2.5 text-xs font-semibold text-rose-700 dark:text-rose-300">
                {reviewError}
              </div>
            )}
            <div className="flex gap-2">
              <input
                value={newComment}
                onChange={(e) => setNewComment(e.target.value)}
                placeholder={isAr ? 'شارك تجربتك مع الطبيب...' : 'Share your experience...'}
                className="h-10 flex-1 rounded-xl border border-[var(--border-default)] bg-[var(--surface-page)] px-3 text-xs focus:border-teal-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={submittingReview || !newComment.trim()}
                className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-teal-600 px-4 text-xs font-bold text-white hover:bg-teal-500 disabled:opacity-50"
              >
                {submittingReview ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                <span>{isAr ? 'إرسال' : 'Submit'}</span>
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};

export default DoctorProfilePage;
