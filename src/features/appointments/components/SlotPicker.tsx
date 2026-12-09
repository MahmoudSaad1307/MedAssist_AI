import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SlotItem, TimeOfDay } from '../models/appointment';
import { bookingDoctorName, useBookingDoctors } from '../models/doctor-directory';
import { Select, SelectTrigger, SelectValue, SelectContent, SelectItem } from '@/shared/ui/Select';
import { RadioGroup, RadioGroupItem } from '@/shared/ui/RadioGroup';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Clock, User, CalendarX } from 'lucide-react';

interface SlotPickerProps {
  slots: SlotItem[];
  selectedSlot: SlotItem | null;
  onSelectSlot: (slot: SlotItem) => void;
  selectedDoctorId?: string | null;
  selectedTimeOfDay?: TimeOfDay;
  onFilterChange?: (filters: { doctor_id: string | null; time_of_day: TimeOfDay }) => void;
}

export const SlotPicker: React.FC<SlotPickerProps> = ({
  slots,
  selectedSlot,
  onSelectSlot,
  selectedDoctorId = null,
  selectedTimeOfDay = 'any',
  onFilterChange,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { data: bookingDoctors = [] } = useBookingDoctors();
  const [doctorId, setDoctorId] = useState<string | null>(selectedDoctorId);
  const [timeOfDay, setTimeOfDay] = useState<TimeOfDay>(selectedTimeOfDay);

  const handleDoctorChange = (val: string) => {
    const newDoc = val === 'all' ? null : val;
    setDoctorId(newDoc);
    onFilterChange?.({ doctor_id: newDoc, time_of_day: timeOfDay });
  };

  const handleTimeOfDayChange = (val: string) => {
    const newTime = val as TimeOfDay;
    setTimeOfDay(newTime);
    onFilterChange?.({ doctor_id: doctorId, time_of_day: newTime });
  };

  // Group slots by date string (YYYY-MM-DD)
  const groupedSlots = slots.reduce<Record<string, SlotItem[]>>((acc, slot) => {
    const dateKey = slot.start.substring(0, 10);
    if (!acc[dateKey]) {
      acc[dateKey] = [];
    }
    acc[dateKey].push(slot);
    return acc;
  }, {});

  const formatDateHeader = (dateStr: string) => {
    const date = new Date(`${dateStr}T12:00:00+02:00`);
    return new Intl.DateTimeFormat(isAr ? 'ar-EG-u-nu-latn' : 'en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Africa/Cairo',
    }).format(date);
  };

  const formatSlotTime = (isoStr: string) => {
    const date = new Date(isoStr);
    return new Intl.DateTimeFormat('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
      timeZone: 'Africa/Cairo',
    }).format(date);
  };

  const hasSlots = Object.keys(groupedSlots).length > 0;

  return (
    <div className="space-y-6 text-start">
      {/* Filters Bar */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 rounded-xl border border-[var(--border-default)] bg-[var(--surface-subtle)] p-4">
        {/* Doctor Filter */}
        <div className="space-y-1.5">
          <label htmlFor="slot-doctor-filter" className="block text-xs font-semibold text-[var(--text-primary)]">
            {isAr ? 'تصفية حسب الطبيب' : 'Filter by Doctor'}
          </label>
          <Select value={doctorId || 'all'} onValueChange={handleDoctorChange}>
            <SelectTrigger id="slot-doctor-filter">
              <SelectValue placeholder={isAr ? 'كل الأطباء المتاحين' : 'All Available Doctors'} />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">{isAr ? 'كل الأطباء المتاحين' : 'All Available Doctors'}</SelectItem>
              {bookingDoctors.map((doc) => (
                <SelectItem key={doc.id} value={doc.id}>
                  {isAr ? `${doc.name_ar} (${doc.specialty_ar})` : `${doc.name_en} (${doc.specialty_en})`}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Time of Day Filter */}
        <div className="space-y-1.5">
          <span className="block text-xs font-semibold text-[var(--text-primary)]">
            {isAr ? 'تصفية حسب وقت اليوم' : 'Filter by Time of Day'}
          </span>
          <RadioGroup
            value={timeOfDay}
            onValueChange={handleTimeOfDayChange}
            className="grid grid-cols-4 gap-1.5"
          >
            {[
              { id: 'time-any', value: 'any', label: isAr ? 'أي وقت' : 'Any' },
              { id: 'time-morning', value: 'morning', label: isAr ? 'الصباح' : 'Morning' },
              { id: 'time-afternoon', value: 'afternoon', label: isAr ? 'بعد الظهر' : 'Afternoon' },
              { id: 'time-evening', value: 'evening', label: isAr ? 'المساء' : 'Evening' },
            ].map((t) => (
              <label
                key={t.value}
                htmlFor={t.id}
                className={`flex items-center justify-center rounded-lg border p-2 text-xs font-medium cursor-pointer transition focus-ring ${
                  timeOfDay === t.value
                    ? 'border-teal-600 bg-[var(--surface-card)] text-teal-700 dark:text-teal-300 shadow-xs font-bold'
                    : 'border-[var(--border-default)] bg-[var(--surface-card)] text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)]'
                }`}
              >
                <RadioGroupItem value={t.value} id={t.id} className="sr-only" />
                <span>{t.label}</span>
              </label>
            ))}
          </RadioGroup>
        </div>
      </div>

      {/* Slots grouped by day */}
      {hasSlots ? (
        <div className="space-y-6">
          {Object.entries(groupedSlots).map(([dateKey, daySlots]) => (
            <div key={dateKey} className="space-y-3">
              <div className="flex items-center gap-2 border-b border-[var(--border-subtle)] pb-2 text-xs font-bold text-[var(--text-primary)]">
                <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400" />
                <span>{formatDateHeader(dateKey)}</span>
                <span className="ms-auto text-[11px] font-normal text-[var(--text-muted)]">
                  {isAr ? `${daySlots.length} متاح` : `${daySlots.length} available`}
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
                {daySlots.map((slot) => {
                  const isSelected = selectedSlot?.slot_id === slot.slot_id;

                  return (
                    <button
                      key={slot.slot_id}
                      type="button"
                      onClick={() => onSelectSlot(slot)}
                      className={`flex flex-col items-start p-3 rounded-xl border text-start transition focus-ring cursor-pointer ${
                        isSelected
                          ? 'border-teal-600 bg-teal-500/10 shadow-xs ring-2 ring-teal-500/30'
                          : 'border-[var(--border-default)] bg-[var(--surface-card)] hover:border-teal-500/50 hover:bg-[var(--surface-subtle)]'
                      }`}
                    >
                      {/* ltr: in Arabic the range must still read start – end */}
                      <span dir="ltr" className="text-sm font-bold text-[var(--text-primary)]">
                        {formatSlotTime(slot.start)} – {formatSlotTime(slot.end)}
                      </span>
                      <span className="flex items-center gap-1 text-[11px] text-[var(--text-secondary)] mt-1 truncate w-full">
                        <User className="h-3 w-3 shrink-0 text-teal-600 dark:text-teal-400" />
                        <span className="truncate">{bookingDoctorName(slot.doctor_id, isAr, bookingDoctors) ?? slot.doctor_name}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      ) : (
        <EmptyState
          icon={CalendarX}
          title={isAr ? 'لا توجد مواعيد متاحة' : 'No Available Slots'}
          description={
            isAr
              ? 'لا توجد مواعيد متاحة بالتواريخ أو الطبيب أو الوقت المختار. جرّب تواريخ أخرى.'
              : 'There are no free clinical slots matching your selected dates, doctor, or time of day. Try selecting another date range.'
          }
        />
      )}
    </div>
  );
};
