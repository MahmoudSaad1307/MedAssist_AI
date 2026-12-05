import React from 'react';
import { usePreferencesStore } from '@/core/preferences/preferences.store';
import type { Appointment } from '../models/appointment';
import { Card, CardContent } from '@/shared/ui/Card';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { useBookingDoctors, bookingDoctorName } from '../models/doctor-directory';
import { Button } from '@/shared/ui/Button';
import { Calendar, Clock, Bell, User, CalendarClock, Ban } from 'lucide-react';

interface AppointmentCardProps {
  appointment: Appointment;
  onCancel?: (appointment: Appointment) => void;
  onReschedule?: (appointment: Appointment) => void;
  className?: string;
}

/** The badge's words on the Arabic page (the shared badge only has English ones). */
const STATUS_AR: Record<Appointment['status'], string> = {
  booked: 'محجوز',
  cancelled: 'ملغى',
  completed: 'مكتمل',
  missed: 'فائت',
};

export const AppointmentCard: React.FC<AppointmentCardProps> = ({
  appointment,
  onCancel,
  onReschedule,
  className,
}) => {
  const { language } = usePreferencesStore();
  const { data: bookingDoctors = [] } = useBookingDoctors();
  const isAr = language === 'ar';

  // Format dates in Egypt local time (+02:00)
  const startDate = new Date(appointment.start);
  const endDate = new Date(appointment.end);
  const reminderDate = new Date(appointment.reminder_at);

  const dateFormatter = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'Africa/Cairo',
  });

  const timeFormatter = new Intl.DateTimeFormat(isAr ? 'ar-EG' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'Africa/Cairo',
  });

  const isBooked = appointment.status === 'booked';
  // A visit booked less than a day ahead has its 24-hour reminder time in the past: then there's nothing to announce.
  const reminderAhead = reminderDate.getTime() > Date.now();

  return (
    <Card className={className}>
      <CardContent className="p-5 space-y-4">
        {/* Top Header Row */}
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
              <User className="h-5 w-5" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-bold text-[var(--text-primary)]">
                {bookingDoctorName(appointment.doctor_id, isAr, bookingDoctors) ?? appointment.doctor_name}
              </h3>
              <span className="text-[11px] font-mono text-[var(--text-muted)]">
                ID: {appointment.appointment_id}
              </span>
            </div>
          </div>
          <StatusBadge status={appointment.status} label={isAr ? STATUS_AR[appointment.status] : undefined} />
        </div>

        {/* Date and Time Details */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 rounded-lg bg-[var(--surface-subtle)] p-3 text-xs text-[var(--text-secondary)]">
          <div className="flex items-center gap-2">
            <Calendar className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span className="font-medium text-[var(--text-primary)]">
              {dateFormatter.format(startDate)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <Clock className="h-4 w-4 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>
              {timeFormatter.format(startDate)} – {timeFormatter.format(endDate)} ({isAr ? 'بتوقيت القاهرة' : 'Cairo +02:00'})
            </span>
          </div>
        </div>

        {/* 24h Reminder notice, only while that reminder is still to come */}
        {isBooked && reminderAhead && (
          <div className="flex items-center gap-2 text-xs text-[var(--text-muted)]">
            <Bell className="h-3.5 w-3.5 text-teal-600 dark:text-teal-400 shrink-0" />
            <span>
              {isAr
                ? `تذكير تلقائي قبل ٢٤ ساعة: ${dateFormatter.format(reminderDate)} الساعة ${timeFormatter.format(reminderDate)}`
                : `Automated 24h reminder scheduled for: ${dateFormatter.format(reminderDate)} at ${timeFormatter.format(reminderDate)}`}
            </span>
          </div>
        )}

        {/* Action Buttons */}
        {isBooked && (onCancel || onReschedule) && (
          <div className="flex items-center justify-end gap-2 pt-2 border-t border-[var(--border-subtle)]">
            {onReschedule && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
                onClick={() => onReschedule(appointment)}
              >
                {isAr ? 'إعادة جدولة' : 'Reschedule'}
              </Button>
            )}
            {onCancel && (
              <Button
                variant="ghost"
                size="sm"
                leftIcon={<Ban className="h-3.5 w-3.5 text-rose-500" />}
                onClick={() => onCancel(appointment)}
                className="text-rose-600 dark:text-rose-400 hover:bg-rose-500/10"
              >
                {isAr ? 'إلغاء الموعد' : 'Cancel'}
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  );
};

