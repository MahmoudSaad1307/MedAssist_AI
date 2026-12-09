import React, { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CheckCircle2, Sparkles, User } from 'lucide-react';
import { Button } from '@/shared/ui/Button';
import { Skeleton } from '@/shared/ui/Skeleton';
import { useSlots } from '../api/appointments.queries';
import { bestSlots, clockText, exactSlot } from '../models/best-slots';
import { useBookingDoctors, bookingDoctorName } from '../models/doctor-directory';
import type { SlotItem, SlotsRequest } from '../models/appointment';

interface BestSlotsProps {
  /** The same search as the full slot list (M2): dates, part of the day and doctor. */
  request: SlotsRequest;
  /** Only these doctors' slots, e.g. a specialty with several doctors. */
  doctorIds?: string[] | null;
  /** The exact time the patient asked for, in minutes after midnight: offered first when free, else the nearest. */
  preferredMinutes?: number | null;
  /** Only the slots this allows, e.g. times after the visit being moved. */
  allow?: (slot: SlotItem) => boolean;
  /** "book" (step 2) or "move" (moving a booked visit): what the buttons and messages say. */
  action?: 'book' | 'move';
  onPick: (slot: SlotItem) => void;
}

/**
 * Step 2's way to book in one tap, also used to move a visit. When the exact time the patient asked for is free, it is
 * offered on its own ("Your time is free", with a Book this time button) and the nearest other times follow. Otherwise
 * the three best free times: the nearest to the asked time, or the earliest.
 */
export const BestSlots: React.FC<BestSlotsProps> = ({
  request,
  doctorIds = null,
  preferredMinutes = null,
  allow,
  action = 'book',
  onPick,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { data: bookingDoctors = [] } = useBookingDoctors();
  const moving = action === 'move';
  const slotsQuery = useSlots(request);
  const yourTimeId = useId();

  const dayFormat = new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    timeZone: 'Africa/Cairo',
  });
  const clock = (iso: string) => iso.slice(11, 16); // contract times are already Egypt time (+02:00)
  const doctorName = (slot: SlotItem) =>
    bookingDoctorName(slot.doctor_id, isAr, bookingDoctors) ?? slot.doctor_name;
  const asked = preferredMinutes !== null ? clockText(preferredMinutes) : null;

  const items = (slotsQuery.data?.items ?? []).filter((slot) => !allow || allow(slot));
  const yourSlot = exactSlot(items, { preferredMinutes, doctorIds });
  const others = bestSlots(
    yourSlot ? items.filter((slot) => slot.slot_id !== yourSlot.slot_id) : items,
    { preferredMinutes, doctorIds }
  );

  let subtitle: string;
  if (yourSlot)
    subtitle = isAr ? 'اختر موعدًا لتأكيده مباشرة.' : 'Pick one to go straight to confirming it.';
  else if (asked)
    subtitle = isAr
      ? `لا يوجد موعد متاح الساعة ${asked}. هذه أقرب المواعيد إليها:`
      : `There's no free time at ${asked}. These are the closest:`;
  else
    subtitle = isAr
      ? 'أقرب المواعيد المتاحة أولًا. اختر موعدًا لتأكيده مباشرة.'
      : 'The earliest free times first. Pick one to go straight to confirming it.';

  const slotCards = (slots: SlotItem[]) => (
    <div className="grid gap-2 sm:grid-cols-3">
      {slots.map((slot) => {
        const day = dayFormat.format(new Date(slot.start));
        return (
          <button
            key={slot.slot_id}
            type="button"
            onClick={() => onPick(slot)}
            aria-label={
              moving
                ? isAr
                  ? `انقل الموعد إلى ${day} الساعة ${clock(slot.start)} مع ${doctorName(slot)}`
                  : `Move to ${day} at ${clock(slot.start)} with ${doctorName(slot)}`
                : isAr
                  ? `احجز ${day} الساعة ${clock(slot.start)} مع ${doctorName(slot)}`
                  : `Book ${day} at ${clock(slot.start)} with ${doctorName(slot)}`
            }
            className="flex flex-col items-start gap-0.5 rounded-xl border border-teal-500/40 bg-teal-500/5 p-3 text-start transition hover:border-teal-600 hover:bg-teal-500/10 focus-ring cursor-pointer"
          >
            <span className="text-[11px] font-semibold text-teal-800 dark:text-teal-300">
              {day}
            </span>
            <span dir="ltr" className="text-sm font-bold text-[var(--text-primary)]">
              {clock(slot.start)} – {clock(slot.end)}
            </span>
            <span className="flex w-full items-center gap-1 truncate text-[11px] text-[var(--text-secondary)]">
              <User className="h-3 w-3 shrink-0" />
              <span className="truncate">{doctorName(slot)}</span>
            </span>
          </button>
        );
      })}
    </div>
  );

  return (
    <>
      {yourSlot && (
        <section
          aria-labelledby={`${yourTimeId}-title`}
          className="rounded-2xl border-2 border-teal-500/60 bg-teal-500/10 p-5 space-y-3"
        >
          <h3
            id={`${yourTimeId}-title`}
            className="flex items-center gap-2 text-sm font-bold text-teal-800 dark:text-teal-300"
          >
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {isAr ? 'الوقت الذي طلبته متاح' : 'Your time is free'}
          </h3>
          <p id={`${yourTimeId}-details`} className="text-sm font-bold text-[var(--text-primary)]">
            {dayFormat.format(new Date(yourSlot.start))}
            {' · '}
            <span dir="ltr">
              {clock(yourSlot.start)} – {clock(yourSlot.end)}
            </span>
            {' · '}
            {doctorName(yourSlot)}
          </p>
          <Button
            type="button"
            variant="primary"
            onClick={() => onPick(yourSlot)}
            aria-describedby={`${yourTimeId}-details`}
            rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
          >
            {moving
              ? isAr
                ? 'انقل موعدي إلى هذا الوقت'
                : 'Move my visit to this time'
              : isAr
                ? 'احجز هذا الموعد'
                : 'Book this time'}
          </Button>
        </section>
      )}

      {!(yourSlot && others.length === 0) && (
        <section
          aria-labelledby="best-slots-title"
          className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)] p-5 space-y-3"
        >
          <div className="space-y-1">
            <h3
              id="best-slots-title"
              className="flex items-center gap-2 text-sm font-bold text-[var(--text-primary)]"
            >
              <Sparkles className="h-4 w-4 text-teal-600 dark:text-teal-400" aria-hidden="true" />
              {yourSlot && asked
                ? isAr
                  ? `مواعيد أخرى قريبة من ${asked}`
                  : `Other times near ${asked}`
                : isAr
                  ? 'أنسب المواعيد لك'
                  : 'Best times for you'}
            </h3>
            {!slotsQuery.isLoading && !slotsQuery.isError && others.length > 0 && (
              <p className="text-[11px] text-[var(--text-secondary)]">{subtitle}</p>
            )}
          </div>

          {slotsQuery.isLoading ? (
            <div className="grid gap-2 sm:grid-cols-3" aria-busy="true">
              {[0, 1, 2].map((key) => (
                <Skeleton key={key} className="h-[72px] rounded-xl" />
              ))}
            </div>
          ) : slotsQuery.isError ? (
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              {moving
                ? isAr
                  ? 'تعذر تحميل المواعيد المتاحة لهذه التواريخ. حاول مرة أخرى.'
                  : "We couldn't load free times for these dates. Please try again."
                : isAr
                  ? 'تعذر تحميل المواعيد المتاحة لهذه التواريخ. راجع التواريخ بالأسفل.'
                  : "We couldn't load free times for these dates. Check the dates below."}
            </p>
          ) : others.length === 0 ? (
            <p role="status" className="text-xs text-[var(--text-secondary)]">
              {moving
                ? isAr
                  ? 'لا توجد مواعيد متاحة بعد موعدك الحالي بهذه الشروط. جرّب يومًا أو وقتًا آخر.'
                  : 'No free times after your current visit match. Try another day or time.'
                : isAr
                  ? 'لا توجد مواعيد متاحة بهذه الشروط. غيّر التواريخ أو الوقت أو الطبيب بالأسفل.'
                  : 'No free times match. Change the dates, time or doctor below.'}
            </p>
          ) : (
            slotCards(others)
          )}
        </section>
      )}
    </>
  );
};
