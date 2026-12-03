import React, { useState } from 'react';
import type { SlotItem, Appointment } from '../models/appointment';
import { useCreateAppointment } from '../api/appointments.queries';
import { useDevStore } from '@/dev/dev-store';
import { bookingDoctorName } from '../models/doctor-directory';
import { Button } from '@/shared/ui/Button';
import { Textarea } from '@/shared/ui/Textarea';
import { VoiceInputButton } from '@/shared/ui/VoiceInputButton';
import { appendSpokenText } from '@/shared/utils/speech-to-text';
import { getErrorMessage } from '@/core/api/error-messages';
import { ApiError } from '@/core/api/api-error';
import { Calendar, Clock, User, Bell, AlertTriangle, ArrowLeft, CheckCircle2 } from 'lucide-react';
import { useCurrentPatientId } from '@/core/auth/current-patient';

interface BookingConfirmProps {
  slot: SlotItem;
  onSuccess: (appointment: Appointment) => void;
  onBackToSlots: () => void;
}

export const BookingConfirm: React.FC<BookingConfirmProps> = ({
  slot,
  onSuccess,
  onBackToSlots,
}) => {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<{ message: string; isSlotTaken: boolean } | null>(null);
  const { language } = useDevStore();
  const patientId = useCurrentPatientId();
  const isAr = language === 'ar';
  const createMutation = useCreateAppointment();
  const doctorName = bookingDoctorName(slot.doctor_id, isAr) ?? slot.doctor_name;

  const formatDate = (isoStr: string) => {
    return new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  const formatTime = (isoStr: string) => {
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }).format(new Date(isoStr));
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    try {
      const created = await createMutation.mutateAsync({
        patient_id: patientId,
        slot_id: slot.slot_id,
        reason_text: reason.trim() || undefined,
      });

      onSuccess(created);
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'SLOT_TAKEN') {
        setError({
          message: isAr
            ? 'حجز مريض آخر هذا الموعد للتو أو لم يعد متاحًا. يرجى اختيار موعد آخر.'
            : 'This slot was just booked by another patient or is no longer available. Please choose another slot.',
          isSlotTaken: true,
        });
      } else {
        setError({
          message: getErrorMessage(err),
          isSlotTaken: false,
        });
      }
    }
  };

  return (
    <form onSubmit={handleConfirm} className="space-y-6 text-start max-w-xl mx-auto">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          {isAr ? 'الخطوة ٤: تأكيد موعدك' : 'Step 4: Confirm Your Appointment'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'راجع تفاصيل الزيارة أدناه. سيصلك تذكير قبل الموعد بـ 24 ساعة.'
            : 'Please review the visit details below. You will get a reminder 24 hours before.'}
        </p>
      </div>

      {/* Selected Slot Summary Card */}
      <div className="rounded-2xl border border-teal-500/30 bg-teal-500/5 p-5 space-y-4">
        <div className="flex items-center gap-2 text-xs font-bold text-teal-700 dark:text-teal-400">
          <Calendar className="h-4 w-4" />
          <span>{isAr ? 'الموعد المختار' : 'Selected Clinical Slot'}</span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="flex items-start gap-3">
            <User className="h-5 w-5 text-[var(--text-muted)] shrink-0 mt-0.5" />
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {isAr ? 'الطبيب' : 'Doctor'}
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {doctorName}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-3">
            <Clock className="h-5 w-5 text-[var(--text-muted)] shrink-0 mt-0.5" />
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                {isAr ? 'التاريخ والوقت (بتوقيت القاهرة)' : 'Date & Time (Cairo Time)'}
              </span>
              <p className="text-sm font-bold text-[var(--text-primary)]">
                {formatDate(slot.start)}
              </p>
              <p className="text-xs text-teal-700 dark:text-teal-400 font-semibold">
                <span dir="ltr">
                  {formatTime(slot.start)} – {formatTime(slot.end)}
                </span>
              </p>
            </div>
          </div>
        </div>

        {/* 24h Reminder notice */}
        <div className="flex items-center gap-2.5 rounded-xl bg-[var(--surface-card)] p-3 border border-teal-500/20 text-xs text-teal-900 dark:text-teal-200">
          <Bell className="h-4 w-4 shrink-0 text-teal-600 dark:text-teal-400" />
          <span>
            {isAr ? (
              <>
                سنرسل لك تذكيرًا قبل الزيارة بـ <strong>24 ساعة</strong>.
              </>
            ) : (
              <>
                We will send you a reminder <strong>24 hours before</strong> the visit.
              </>
            )}
          </span>
        </div>
      </div>

      {/* Visit reason input, typed or spoken */}
      <div className="space-y-2">
        <Textarea
          label={isAr ? 'سبب الزيارة / الأعراض (اختياري)' : 'Reason for visit / symptoms (optional)'}
          placeholder={
            isAr
              ? 'مثال: متابعة ضغط الدم وتجديد الروشتة'
              : 'e.g. Follow-up blood pressure check and prescription renewal'
          }
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          rows={3}
          helperText={
            isAr
              ? 'التفاصيل المختصرة تساعد طبيبك على الاستعداد لزيارتك.'
              : 'Brief details will help your doctor prepare for your visit.'
          }
        />
        <VoiceInputButton
          language={language}
          disabled={createMutation.isPending}
          onText={(spoken) => setReason((current) => appendSpokenText(current, spoken))}
        />
      </div>

      {/* Error / Slot Taken state */}
      {error && (
        <div
          className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 space-y-3 text-rose-800 dark:text-rose-300"
          role="alert"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400 mt-0.5" />
            <div className="space-y-1">
              <span className="text-xs font-bold">{isAr ? 'لم يكتمل الحجز' : 'Booking Not Completed'}</span>
              <p className="text-xs">{error.message}</p>
            </div>
          </div>

          {error.isSlotTaken && (
            <div className="pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onBackToSlots}
                leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
              >
                {isAr ? 'اختر موعدًا آخر' : 'Choose Another Slot'}
              </Button>
            </div>
          )}
        </div>
      )}

      {/* Action Buttons */}
      <div className="flex items-center justify-between pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onBackToSlots}
          leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
        >
          {isAr ? 'العودة إلى المواعيد' : 'Back to Slots'}
        </Button>
        <Button
          type="submit"
          variant="primary"
          isLoading={createMutation.isPending}
          leftIcon={<CheckCircle2 className="h-4 w-4" />}
        >
          {isAr ? 'تأكيد وحجز الموعد' : 'Confirm & Book Appointment'}
        </Button>
      </div>
    </form>
  );
};

