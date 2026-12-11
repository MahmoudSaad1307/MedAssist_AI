import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useQueryClient } from '@tanstack/react-query';
import { AlertCircle, ArrowLeft, CalendarClock } from 'lucide-react';
import type { Appointment, ParseIntentResponse, SlotItem } from '../models/appointment';
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
  DialogClose,
} from '@/shared/ui/Dialog';
import { Button } from '@/shared/ui/Button';
import { useToast } from '@/shared/ui/use-toast';
import { ApiError } from '@/core/api/api-error';
import { getErrorMessage } from '@/core/api/error-messages';
import { IntentForm } from './IntentForm';
import { BestSlots } from './BestSlots';
import { useRescheduleAppointment } from '../api/appointments.queries';
import { appointmentKeys } from '../api/appointments.keys';
import { requestedMinutes } from '../models/best-slots';
import { asSoonAsPossible } from '../models/booking-chat';
import { useBookingDoctors, bookingDoctorName } from '../models/doctor-directory';
import { clinicToday } from '../models/clinic-dates';
import { canMoveTo, rescheduleSearch } from '../models/reschedule';

interface RescheduleFlowProps {
  appointment: Appointment | null;
  /** The patient's appointments, so the visit is never moved to a time they already have another visit. */
  otherAppointments?: Appointment[];
  isOpen: boolean;
  onClose: () => void;
}

const dayFormat = (isAr: boolean) =>
  new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Cairo',
  });

/** "Thu 3 Dec · 12:00 – 12:30". Contract times are already Egypt time; the range stays left to right in Arabic. */
const VisitTime: React.FC<{ start: string; end: string; isAr: boolean }> = ({ start, end, isAr }) => (
  <>
    {dayFormat(isAr).format(new Date(start))}
    {' · '}
    <span dir="ltr">
      {start.slice(11, 16)} – {end.slice(11, 16)}
    </span>
  </>
);

/**
 * Moving a booked visit the way it was booked. The patient types or says when, in the same box and conversation as
 * booking step 1 (without the doctor question, since the visit stays with the same doctor). Then they pick one of the
 * best free times, and confirm. Only free times after the current visit are offered, never one when the patient has
 * another visit, and M6 refuses an earlier time too.
 */
export const RescheduleFlow: React.FC<RescheduleFlowProps> = ({
  appointment,
  otherAppointments = [],
  isOpen,
  onClose,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { data: bookingDoctors = [] } = useBookingDoctors();
  if (!appointment) return null;
  const doctor = bookingDoctorName(appointment.doctor_id, isAr, bookingDoctors) ?? appointment.doctor_name;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>{isAr ? 'تغيير موعد الزيارة' : 'Reschedule Appointment'}</DialogTitle>
              <DialogDescription>
                {isAr ? 'موعدك الحالي: ' : 'Your visit: '}
                <VisitTime start={appointment.start} end={appointment.end} isAr={isAr} />
                {isAr ? `، مع ${doctor}.` : `, with ${doctor}.`}
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>
        {/* The dialog removes its content when it closes, so every reschedule starts from the first step. */}
        <RescheduleSteps
          appointment={appointment}
          otherAppointments={otherAppointments}
          doctor={doctor}
          isAr={isAr}
          onDone={onClose}
        />
      </DialogContent>
    </Dialog>
  );
};

interface RescheduleStepsProps {
  appointment: Appointment;
  otherAppointments: Appointment[];
  doctor: string;
  isAr: boolean;
  onDone: () => void;
}

const RescheduleSteps: React.FC<RescheduleStepsProps> = ({
  appointment,
  otherAppointments,
  doctor,
  isAr,
  onDone,
}) => {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const rescheduleMutation = useRescheduleAppointment();
  // What the patient asked for and what M1 made of it (null while still asking), then the time they picked.
  const [asked, setAsked] = useState<{ result: ParseIntentResponse; text: string } | null>(null);
  const [requestText, setRequestText] = useState('');
  const [chosen, setChosen] = useState<SlotItem | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  const errorBox = errorText && (
    <div
      role="alert"
      className="flex items-center gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400 border border-rose-500/20"
    >
      <AlertCircle className="h-4 w-4 shrink-0" />
      <span>{errorText}</span>
    </div>
  );
  const backIcon = <ArrowLeft className="h-4 w-4 rtl:rotate-180" />;

  // 1. When to: typed or spoken, with the same follow-up questions as booking step 1.
  if (!asked) {
    return (
      <div className="space-y-4 py-2">
        <IntentForm
          variant="reschedule"
          visit={appointment}
          doctorChosen
          initialText={requestText}
          onSuccess={(result, text) => {
            setAsked({ result, text });
            setRequestText(text);
          }}
        />
        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">{isAr ? 'رجوع' : 'Cancel'}</Button>
          </DialogClose>
        </DialogFooter>
      </div>
    );
  }

  // 3. Confirm the move.
  if (chosen) {
    const confirm = async () => {
      setErrorText(null);
      try {
        await rescheduleMutation.mutateAsync({
          appointment_id: appointment.appointment_id,
          patient_id: appointment.patient_id,
          new_slot_id: chosen.slot_id,
        });
        const day = dayFormat(isAr).format(new Date(chosen.start));
        const time = chosen.start.slice(11, 16);
        toast.success(
          isAr ? 'تم تغيير الموعد' : 'Appointment Rescheduled',
          isAr
            ? `موعدك الجديد ${day} الساعة ${time} مع ${doctor}.`
            : `Your visit is now on ${day} at ${time} with ${doctor}.`
        );
        onDone();
      } catch (error: unknown) {
        if (error instanceof ApiError && error.code === 'SLOT_TAKEN') {
          // Someone booked it first: back to the free times, fetched again without it.
          void queryClient.invalidateQueries({ queryKey: appointmentKeys.slots() });
          setChosen(null);
          setErrorText(
            isAr
              ? 'حجز شخص آخر هذا الوقت للتو. اختر وقتًا آخر.'
              : 'Someone else just booked that time. Please pick another one.'
          );
          return;
        }
        const message = getErrorMessage(error);
        setErrorText(message);
        toast.error(isAr ? 'تعذر تغيير الموعد' : 'Reschedule Failed', message);
      }
    };

    return (
      <div className="space-y-4 py-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">
          {isAr ? 'هل تريد نقل موعدك؟' : 'Move your visit?'}
        </h3>
        <dl className="grid gap-3 rounded-2xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4 text-sm">
          <div className="space-y-0.5">
            <dt className="text-[11px] font-semibold text-[var(--text-muted)]">{isAr ? 'من' : 'From'}</dt>
            <dd className="text-[var(--text-secondary)]">
              <VisitTime start={appointment.start} end={appointment.end} isAr={isAr} />
              {' · '}
              {doctor}
            </dd>
          </div>
          <div className="space-y-0.5">
            <dt className="text-[11px] font-semibold text-[var(--text-muted)]">{isAr ? 'إلى' : 'To'}</dt>
            <dd className="font-bold text-teal-800 dark:text-teal-300">
              <VisitTime start={chosen.start} end={chosen.end} isAr={isAr} />
              {' · '}
              {doctor}
            </dd>
          </div>
        </dl>
        {errorBox}
        <DialogFooter>
          <Button
            variant="secondary"
            leftIcon={backIcon}
            onClick={() => {
              setChosen(null);
              setErrorText(null);
            }}
          >
            {isAr ? 'اختيار وقت آخر' : 'Pick another time'}
          </Button>
          <Button
            variant="primary"
            isLoading={rescheduleMutation.isPending}
            onClick={() => void confirm()}
          >
            {isAr ? 'تأكيد الموعد الجديد' : 'Confirm New Time'}
          </Button>
        </DialogFooter>
      </div>
    );
  }

  // 2. The best free times for what was asked, after the current visit.
  const search = rescheduleSearch(asked.result, appointment, clinicToday());
  const earliest = asSoonAsPossible(asked.result.summary_text);
  const otherDoctorNamed =
    asked.result.intent.doctor_id !== null && asked.result.intent.doctor_id !== appointment.doctor_id;

  return (
    <div className="space-y-4 py-2">
      <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-4 space-y-1.5">
        <p className="text-xs font-bold text-teal-800 dark:text-teal-300">
          {isAr ? 'ما فهمه المساعد الذكي' : 'What we understood'}
        </p>
        <p className="text-sm font-bold text-[var(--text-primary)] [overflow-wrap:anywhere]">
          {earliest ? (
            isAr ? (
              'أقرب المواعيد المتاحة بعد موعدك الحالي'
            ) : (
              'The earliest free times after your current visit'
            )
          ) : (
            <>&ldquo;{asked.result.summary_text}&rdquo;</>
          )}
        </p>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {isAr
            ? `نعرض فقط المواعيد المتاحة مع ${doctor} بعد موعدك الحالي.`
            : `Only free times with ${doctor} after your current visit are shown.`}
        </p>
        {otherDoctorNamed && (
          <p className="text-[11px] text-[var(--text-secondary)]">
            {isAr
              ? 'يبقى الموعد مع نفس الطبيب عند تغييره. لزيارة طبيب آخر، ألغِ هذا الموعد واحجز موعدًا جديدًا.'
              : 'A moved visit stays with the same doctor. To see another doctor, cancel this visit and book a new one.'}
          </p>
        )}
      </div>

      {errorBox}

      {search ? (
        <BestSlots
          request={search}
          preferredMinutes={requestedMinutes(asked.result.summary_text)}
          allow={(slot) => canMoveTo(slot, appointment, otherAppointments)}
          action="move"
          onPick={(slot) => {
            setChosen(slot);
            setErrorText(null);
          }}
        />
      ) : (
        <p
          role="status"
          className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-4 text-xs text-[var(--text-secondary)]"
        >
          {isAr ? 'موعدك الحالي ' : 'Your visit is on '}
          <VisitTime start={appointment.start} end={appointment.end} isAr={isAr} />
          {isAr
            ? '، ويمكن نقله إلى وقت لاحق فقط. اختر يومًا بعده.'
            : ', and it can only move to a later time. Try a day after it.'}
        </p>
      )}

      <DialogFooter>
        <Button
          variant="secondary"
          leftIcon={backIcon}
          onClick={() => {
            setAsked(null);
            setErrorText(null);
          }}
        >
          {isAr ? 'تعديل الطلب' : 'Change my request'}
        </Button>
        <DialogClose asChild>
          <Button variant="ghost">{isAr ? 'إغلاق' : 'Close'}</Button>
        </DialogClose>
      </DialogFooter>
    </div>
  );
};
