import React from 'react';
import { useTranslation } from 'react-i18next';
import { Sparkles, User } from 'lucide-react';
import { Skeleton } from '@/shared/ui/Skeleton';
import { useSlots } from '../api/appointments.queries';
import { bestSlots } from '../models/best-slots';
import { bookingDoctorName } from '../models/doctor-directory';
import type { SlotItem, SlotsRequest } from '../models/appointment';

interface BestSlotsProps {
  /** The same search as the full slot list (M2): dates, part of the day and doctor. */
  request: SlotsRequest;
  /** Only these doctors' slots, e.g. a specialty with several doctors. */
  doctorIds?: string[] | null;
  /** The exact time the patient asked for, in minutes after midnight: the nearest slots come first. */
  preferredMinutes?: number | null;
  onPick: (slot: SlotItem) => void;
}

/** The three best free slots, shown right after the request is understood, so the patient can book in one tap. */
export const BestSlots: React.FC<BestSlotsProps> = ({ request, doctorIds = null, preferredMinutes = null, onPick }) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const slotsQuery = useSlots(request);

  const dayFormat = new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Cairo',
  });
  const clock = (iso: string) => iso.slice(11, 16); // contract times are already Egypt time (+02:00)
  const best = slotsQuery.data ? bestSlots(slotsQuery.data.items, { preferredMinutes, doctorIds }) : [];

  return (
    <section
      aria-labelledby="best-slots-title"
      className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-3"
    >
      <div className="space-y-1">
        <h3 id="best-slots-title" className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]">
          <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" />
          {isAr ? 'أنسب المواعيد لك' : 'Best times for you'}
        </h3>
        <p className="text-[11px] text-[var(--text-secondary)]">
          {preferredMinutes !== null
            ? isAr
              ? 'الأقرب إلى الوقت الذي طلبته أولًا. اختر موعدًا لتأكيده مباشرة.'
              : 'Closest to the time you asked for first. Pick one to go straight to confirming it.'
            : isAr
              ? 'أقرب المواعيد المتاحة أولًا. اختر موعدًا لتأكيده مباشرة.'
              : 'The earliest free times first. Pick one to go straight to confirming it.'}
        </p>
      </div>

      {slotsQuery.isLoading ? (
        <div className="grid gap-2 sm:grid-cols-3" aria-busy="true">
          {[0, 1, 2].map((key) => (
            <Skeleton key={key} className="h-[72px] rounded-xl" />
          ))}
        </div>
      ) : slotsQuery.isError ? (
        <p role="status" className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'تعذر تحميل المواعيد المتاحة لهذه التواريخ. راجع التواريخ بالأسفل.'
            : "We couldn't load free times for these dates. Check the dates below."}
        </p>
      ) : best.length === 0 ? (
        <p role="status" className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'لا توجد مواعيد متاحة بهذه الشروط. غيّر التواريخ أو الوقت أو الطبيب بالأسفل.'
            : 'No free times match. Change the dates, time or doctor below.'}
        </p>
      ) : (
        <div className="grid gap-2 sm:grid-cols-3">
          {best.map((slot) => {
            const doctorName = bookingDoctorName(slot.doctor_id, isAr) ?? slot.doctor_name;
            const day = dayFormat.format(new Date(slot.start));
            return (
              <button
                key={slot.slot_id}
                type="button"
                onClick={() => onPick(slot)}
                aria-label={
                  isAr
                    ? `احجز ${day} الساعة ${clock(slot.start)} مع ${doctorName}`
                    : `Book ${day} at ${clock(slot.start)} with ${doctorName}`
                }
                className="flex flex-col items-start gap-0.5 rounded-xl border border-teal-500/40 bg-teal-500/5 p-3 text-start transition hover:border-teal-600 hover:bg-teal-500/10 focus-ring cursor-pointer"
              >
                <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">{day}</span>
                <span dir="ltr" className="text-sm font-bold text-[var(--text-primary)]">
                  {clock(slot.start)} – {clock(slot.end)}
                </span>
                <span className="flex w-full items-center gap-1 truncate text-[11px] text-[var(--text-secondary)]">
                  <User className="h-3 w-3 shrink-0" />
                  <span className="truncate">{doctorName}</span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
