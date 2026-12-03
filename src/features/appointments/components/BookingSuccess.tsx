import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Appointment } from '../models/appointment';
import { AppointmentCard } from './AppointmentCard';
import { Button } from '@/shared/ui/Button';
import { CheckCircle2, CalendarPlus, ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';

interface BookingSuccessProps {
  appointment: Appointment;
  onBookAnother: () => void;
}

export const BookingSuccess: React.FC<BookingSuccessProps> = ({
  appointment,
  onBookAnother,
}) => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  return (
    <div className="space-y-6 text-start max-w-xl mx-auto">
      {/* Success banner */}
      <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-6 text-center space-y-3">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="h-6 w-6" />
        </div>
        <h2 className="text-xl font-bold text-[var(--text-primary)]">
          {isAr ? 'تم تأكيد الموعد!' : 'Appointment Confirmed!'}
        </h2>
        <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
          {isAr
            ? 'تم حجز زيارتك. سنذكّرك بها قبل موعدها بـ 24 ساعة.'
            : "Your visit is booked. We'll remind you 24 hours before it."}
        </p>
      </div>

      {/* Appointment card display */}
      <div className="space-y-2">
        <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          {isAr ? 'تفاصيل الموعد' : 'Appointment Details'}
        </span>
        <AppointmentCard appointment={appointment} />
      </div>

      {/* Action buttons */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-4 border-t border-[var(--border-default)]">
        <Button
          type="button"
          variant="outline"
          onClick={onBookAnother}
          leftIcon={<CalendarPlus className="h-4 w-4" />}
          className="w-full sm:w-auto"
        >
          {isAr ? 'حجز موعد آخر' : 'Book Another Appointment'}
        </Button>
        <Link to="/appointments" className="w-full sm:w-auto">
          <Button
            type="button"
            variant="primary"
            rightIcon={<ArrowRight className="h-4 w-4 rtl:rotate-180" />}
            className="w-full"
          >
            {isAr ? 'الذهاب إلى مواعيدي' : 'Go to My Appointments'}
          </Button>
        </Link>
      </div>
    </div>
  );
};

