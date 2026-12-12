import React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { UserPlus, X } from 'lucide-react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import {
  registerPatientSchema,
  type RegisterPatientFormValues,
} from '../models/patient.schemas';
import type { RegisterPatientRequest } from '../models/patient';

interface RegisterPatientModalProps {
  isOpen: boolean;
  isSubmitting: boolean;
  errorMessage?: string | null;
  onClose: () => void;
  onSubmit: (data: RegisterPatientRequest) => Promise<void> | void;
}

export const RegisterPatientModal: React.FC<RegisterPatientModalProps> = ({
  isOpen,
  isSubmitting,
  errorMessage,
  onClose,
  onSubmit,
}) => {
  const { language } = usePreferencesStore();
  const isAr = language === 'ar';
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RegisterPatientFormValues>({
    resolver: zodResolver(registerPatientSchema),
    defaultValues: {
      full_name: '',
      date_of_birth: '1988-04-15',
      gender: 'male',
      phone: '',
      email: '',
      language: 'ar',
      address: '',
    },
  });

  if (!isOpen) return null;

  const submitHandler = async (values: RegisterPatientFormValues) => {
    try {
      await onSubmit({
        full_name: values.full_name,
        date_of_birth: values.date_of_birth,
        gender: values.gender,
        phone: values.phone || null,
        email: values.email || null,
        language: values.language,
        address: values.address || null,
      });
      reset();
    } catch {
      // Keep entered values intact so the user can fix validation/server errors.
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="register-patient-title"
    >
      <div className="w-full max-w-lg rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-6 shadow-xl space-y-5 text-start">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] pb-3">
          <div className="flex items-center gap-2">
            <UserPlus className="h-5 w-5 text-teal-600 dark:text-teal-400" aria-hidden="true" />
            <h2 id="register-patient-title" className="text-base font-bold text-[var(--text-primary)]">
              {isAr ? 'تسجيل ملف مريض جديد' : 'Register New Patient'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={isAr ? 'إغلاق نافذة التسجيل' : 'Close registration modal'}
            className="touch-target flex h-9 w-9 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit(submitHandler)} className="space-y-4" noValidate>
          {errorMessage && (
            <div
              role="alert"
              className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              {errorMessage}
            </div>
          )}
          <div>
            <label htmlFor="pat-full-name" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
              {isAr ? 'الاسم الكامل *' : 'Full Name *'}
            </label>
            <input
              id="pat-full-name"
              type="text"
              placeholder={isAr ? 'مثال: أحمد محمد علي' : 'e.g. Demo Patient Four'}
              {...register('full_name')}
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] focus-ring"
            />
            {errors.full_name && (
              <p className="mt-1 text-xs text-rose-600">{errors.full_name.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="pat-dob" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'تاريخ الميلاد *' : 'Date of Birth *'}
              </label>
              <input
                id="pat-dob"
                type="date"
                {...register('date_of_birth')}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring"
              />
              {errors.date_of_birth && (
                <p className="mt-1 text-xs text-rose-600">{errors.date_of_birth.message}</p>
              )}
            </div>

            <div>
              <label htmlFor="pat-gender" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'النوع *' : 'Gender *'}
              </label>
              <select
                id="pat-gender"
                {...register('gender')}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring"
              >
                <option value="male">{isAr ? 'ذكر' : 'Male'}</option>
                <option value="female">{isAr ? 'أنثى' : 'Female'}</option>
                <option value="other">{isAr ? 'أخرى' : 'Other'}</option>
              </select>
            </div>

            <div>
              <label htmlFor="pat-lang" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'اللغة المفضلة *' : 'Preferred Language *'}
              </label>
              <select
                id="pat-lang"
                {...register('language')}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3 py-2 text-sm text-[var(--text-primary)] focus-ring"
              >
                <option value="ar">{isAr ? 'العربية (ar)' : 'Arabic (ar)'}</option>
                <option value="en">{isAr ? 'الإنجليزية (en)' : 'English (en)'}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="pat-phone" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'رقم الهاتف' : 'Phone'}
              </label>
              <input
                id="pat-phone"
                type="text"
                dir="ltr"
                placeholder="+20100..."
                {...register('phone')}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] text-start focus-ring"
              />
            </div>

            <div>
              <label htmlFor="pat-email" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
                {isAr ? 'البريد الإلكتروني' : 'Email'}
              </label>
              <input
                id="pat-email"
                type="email"
                dir="ltr"
                placeholder="patient@example.com"
                {...register('email')}
                className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] text-start focus-ring"
              />
              {errors.email && (
                <p className="mt-1 text-xs text-rose-600">{errors.email.message}</p>
              )}
            </div>
          </div>

          <div>
            <label htmlFor="pat-address" className="block text-xs font-semibold text-[var(--text-primary)] mb-1">
              {isAr ? 'المدينة / العنوان' : 'City / Address'}
            </label>
            <input
              id="pat-address"
              type="text"
              placeholder={isAr ? 'القاهرة، مصر' : 'Cairo, Egypt'}
              {...register('address')}
              className="w-full rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] px-3.5 py-2 text-sm text-[var(--text-primary)] focus-ring"
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[var(--border-subtle)]">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[40px] rounded-xl border border-[var(--border-default)] px-4 py-2 text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] focus-ring"
            >
              {isAr ? 'إلغاء' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={isSubmitting}
              className="min-h-[40px] rounded-xl bg-teal-600 px-5 py-2 text-xs font-semibold text-white hover:bg-teal-500 focus-ring disabled:opacity-50"
            >
              {isSubmitting ? (isAr ? 'جاري التسجيل...' : 'Registering...') : isAr ? 'تسجيل المريض' : 'Register Patient'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

