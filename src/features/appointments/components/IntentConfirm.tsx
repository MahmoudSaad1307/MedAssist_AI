import React, { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ParsedIntent, ParseIntentResponse, SlotItem, TimeOfDay } from '../models/appointment';
import { useBookingDoctors, type BookingDoctor } from '../models/doctor-directory';
import { clockText, partOfDay } from '../models/best-slots';
import { BestSlots } from './BestSlots';
import { Button } from '@/shared/ui/Button';
import { Input } from '@/shared/ui/Input';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/RadioGroup';
import { cn } from '@/shared/utils/cn';
import { Bot, ArrowRight, ArrowLeft, ChevronDown, SlidersHorizontal } from 'lucide-react';

interface IntentConfirmProps {
  parsedData: ParseIntentResponse;
  /** M1's intent with the page's doctor choice filled in (a doctor from the specialty, or from the link). */
  initialIntent: ParsedIntent;
  rawText: string;
  /** The exact time the patient asked for (minutes after midnight), read from summary_text, or null. */
  preferredMinutes: number | null;
  /** The doctors with the specialty the patient asked for (M1 intent.specialty), if any. */
  specialtyDoctors: BookingDoctor[];
  onConfirm: (confirmedIntent: ParsedIntent) => void;
  onBack: () => void;
  /** A suggested slot was picked: go straight to confirming it. */
  onPickSlot: (slot: SlotItem, intent: ParsedIntent) => void;
}

const TIMES_OF_DAY: { value: TimeOfDay; en: string; ar: string }[] = [
  { value: 'any', en: 'Any', ar: 'أي وقت' },
  { value: 'morning', en: 'Morning', ar: 'الصباح' },
  { value: 'afternoon', en: 'Afternoon', ar: 'بعد الظهر' },
  { value: 'evening', en: 'Evening', ar: 'المساء' },
];

/**
 * Step 2: what the AI understood, and the quickest way to book it. The best times (or the exact time asked for, when
 * free) come first; the search settings stay folded until the patient wants to change them.
 */
export const IntentConfirm: React.FC<IntentConfirmProps> = ({
  parsedData,
  initialIntent,
  rawText,
  preferredMinutes,
  specialtyDoctors,
  onConfirm,
  onBack,
  onPickSlot,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { data: bookingDoctors = [] } = useBookingDoctors();
  const [intent, setIntent] = useState<ParsedIntent>({ ...initialIntent });
  const [adjusting, setAdjusting] = useState(false);
  const adjustId = useId();
  const askedSpecialty = specialtyDoctors[0];

  // The service turns an exact time into its part of the day ("10:00" -> morning); say so while it still applies.
  const askedTime = preferredMinutes !== null ? clockText(preferredMinutes) : null;
  const askedPart = preferredMinutes !== null ? partOfDay(preferredMinutes) : null;
  const askedPartLabel = TIMES_OF_DAY.find((time) => time.value === askedPart);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onConfirm(intent);
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6 text-start max-w-xl mx-auto">
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[var(--text-primary)]">
          {isAr ? 'الخطوة ٢: تأكيد ما فهمناه' : 'Step 2: Confirm What We Understood'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)]">
          {isAr
            ? 'لا يحجز الذكاء الاصطناعي أي موعد بنفسه. راجع ما فهمناه ثم اختر الموعد.'
            : 'The AI never books an appointment by itself. Review what we understood, then pick a time.'}
        </p>
      </div>

      {/* AI Understanding Summary Card */}
      <div className="rounded-2xl border border-teal-500/30 bg-teal-500/10 p-5 space-y-3">
        {/* No confidence badge: M1's confidence is the AI's own guess, not a measurement. The field stays in M1's
            answer (the contract requires it); the page just doesn't show it. */}
        <div className="flex items-center gap-2 text-xs font-bold text-teal-800 dark:text-teal-300">
          <Bot className="h-4 w-4" />
          <span>{isAr ? 'ما فهمه المساعد الذكي' : 'AI Intent Interpretation'}</span>
        </div>

        <p className="text-sm font-bold text-[var(--text-primary)]">
          &ldquo;{parsedData.summary_text}&rdquo;
        </p>

        {askedSpecialty && (
          <p className="text-xs text-[var(--text-primary)]">
            <span className="font-semibold">{isAr ? 'التخصص: ' : 'Specialty: '}</span>
            {isAr ? askedSpecialty.specialty_ar : askedSpecialty.specialty_en}
            {' · '}
            {specialtyDoctors
              .map((doctor) => (isAr ? doctor.name_ar : doctor.name_en))
              .join(isAr ? '، ' : ', ')}
          </p>
        )}

        <p className="text-[11px] text-[var(--text-secondary)] italic [overflow-wrap:anywhere]">
          {isAr ? 'من طلبك: ' : 'Extracted from your request: '}
          {/* Isolated: an English request on the Arabic page keeps its full stop and quote marks in place. */}
          <bdi>&ldquo;{rawText}&rdquo;</bdi>
        </p>
      </div>

      {/* The exact time asked for when free, and the best other times, bookable in one tap */}
      <BestSlots
        request={{
          date_from: intent.date_from,
          date_to: intent.date_to,
          time_of_day: intent.time_of_day,
          doctor_id: intent.doctor_id,
        }}
        doctorIds={intent.doctor_id ? null : specialtyDoctors.map((doctor) => doctor.id)}
        preferredMinutes={preferredMinutes}
        onPick={(slot) => onPickSlot(slot, intent)}
      />

      {/* The search settings, folded until the patient wants to change them */}
      <div className="rounded-2xl border border-[var(--border-default)] bg-[var(--surface-card)]">
        <button
          type="button"
          aria-expanded={adjusting}
          aria-controls={adjustId}
          onClick={() => setAdjusting((open) => !open)}
          className="flex w-full items-center justify-between gap-2 rounded-2xl px-5 py-3.5 text-sm font-semibold text-[var(--text-primary)] transition hover:bg-[var(--surface-subtle)] focus-ring cursor-pointer"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal
              className="h-4 w-4 text-teal-600 dark:text-teal-400"
              aria-hidden="true"
            />
            {isAr ? 'تغيير التاريخ أو الوقت أو الطبيب' : 'Change dates, time or doctor'}
          </span>
          <ChevronDown
            className={cn('h-4 w-4 transition', adjusting && 'rotate-180')}
            aria-hidden="true"
          />
        </button>

        {adjusting && (
          <div id={adjustId} className="space-y-4 border-t border-[var(--border-default)] p-5">
            {/* Date Range inputs */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Input
                label={isAr ? 'البحث من' : 'Search From'}
                type="date"
                value={intent.date_from}
                onChange={(e) => setIntent({ ...intent, date_from: e.target.value })}
                required
              />
              <Input
                label={isAr ? 'البحث حتى (14 يومًا كحد أقصى)' : 'Search To (max 14 days)'}
                type="date"
                value={intent.date_to}
                onChange={(e) => setIntent({ ...intent, date_to: e.target.value })}
                required
              />
            </div>

            {/* Time of day radio group */}
            <div className="space-y-1.5">
              <span className="block text-xs font-semibold text-[var(--text-primary)]">
                {isAr ? 'الوقت المفضل من اليوم' : 'Preferred Time of Day'}
              </span>
              {askedTime && askedPartLabel && intent.time_of_day === askedPart && (
                <p className="text-[11px] text-[var(--text-secondary)]">
                  {isAr
                    ? `طلبت حوالي الساعة ${askedTime}، لذلك تم اختيار ${askedPartLabel.ar}.`
                    : `You asked for around ${askedTime}, so ${askedPartLabel.en.toLowerCase()} is chosen.`}
                </p>
              )}
              <RadioGroup
                value={intent.time_of_day}
                onValueChange={(val) => setIntent({ ...intent, time_of_day: val as TimeOfDay })}
                className="grid grid-cols-4 gap-2"
              >
                {TIMES_OF_DAY.map((time) => (
                  <label
                    key={time.value}
                    htmlFor={`intent-${time.value}`}
                    className={`flex items-center justify-center rounded-lg border p-2 text-xs font-medium cursor-pointer transition focus-ring ${
                      intent.time_of_day === time.value
                        ? 'border-teal-600 bg-teal-500/10 text-teal-700 dark:text-teal-300 shadow-xs font-bold'
                        : 'border-[var(--border-default)] hover:bg-[var(--surface-subtle)]'
                    }`}
                  >
                    <RadioGroupItem
                      value={time.value}
                      id={`intent-${time.value}`}
                      className="sr-only"
                    />
                    <span>{isAr ? time.ar : time.en}</span>
                  </label>
                ))}
              </RadioGroup>
            </div>

            {/* Doctor selection */}
            <div className="space-y-1.5">
              <label
                htmlFor="intent-doc-select"
                className="block text-xs font-semibold text-[var(--text-primary)]"
              >
                {isAr ? 'الطبيب / التخصص' : 'Doctor / Specialist'}
              </label>
              <Select
                value={intent.doctor_id || 'all'}
                onValueChange={(val) =>
                  setIntent({ ...intent, doctor_id: val === 'all' ? null : val })
                }
              >
                <SelectTrigger id="intent-doc-select">
                  <SelectValue placeholder={isAr ? 'أي طبيب متاح' : 'Any Available Doctor'} />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">
                    {isAr ? 'أي طبيب متاح' : 'Any Available Doctor'}
                  </SelectItem>
                  {bookingDoctors.map((doc) => (
                    <SelectItem key={doc.id} value={doc.id}>
                      {isAr
                        ? `${doc.name_ar} (${doc.specialty_ar})`
                        : `${doc.name_en} (${doc.specialty_en})`}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        )}
      </div>

      <div className="flex items-center justify-between gap-2 pt-2">
        <Button
          type="button"
          variant="outline"
          onClick={onBack}
          leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
        >
          {isAr ? 'تعديل الطلب' : 'Change Request'}
        </Button>
        <Button
          type="submit"
          variant="outline"
          rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
        >
          {isAr ? 'عرض كل المواعيد المتاحة' : 'See all free times'}
        </Button>
      </div>
    </form>
  );
};
