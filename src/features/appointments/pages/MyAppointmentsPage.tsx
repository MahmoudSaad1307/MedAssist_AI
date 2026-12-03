import React, { useState } from 'react';
import { Calendar, Plus, RefreshCw } from 'lucide-react';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import { Link, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAppointments } from '../api/appointments.queries';
import { useDevStore } from '@/dev/dev-store';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/Tabs';
import { AppointmentCard } from '../components/AppointmentCard';
import { CancelDialog } from '../components/CancelDialog';
import { RescheduleFlow } from '../components/RescheduleFlow';
import { EmptyState } from '@/shared/ui/EmptyState';
import { Button } from '@/shared/ui/Button';
import type { Appointment } from '../models/appointment';

type TabKey = 'upcoming' | 'past' | 'cancelled' | 'all';

const MyAppointmentsPage: React.FC = () => {
  const { t, i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const navigate = useNavigate();
  const { role } = useDevStore();
  const [activeTab, setActiveTab] = useState<TabKey>('upcoming');
  const [cancellingAppointment, setCancellingAppointment] = useState<Appointment | null>(null);
  const [reschedulingAppointment, setReschedulingAppointment] = useState<Appointment | null>(null);

  const patientId = role === 'patient' ? 'pat_001' : 'pat_001';

  const appointmentsQuery = useAppointments({
    patient_id: patientId,
  });

  const filterAppointments = (items: Appointment[], tab: TabKey): Appointment[] => {
    switch (tab) {
      case 'upcoming':
        return items.filter((a) => a.status === 'booked');
      case 'past':
        return items.filter((a) => a.status === 'completed' || a.status === 'missed');
      case 'cancelled':
        return items.filter((a) => a.status === 'cancelled');
      case 'all':
      default:
        return items;
    }
  };

  return (
    <div className="space-y-6 max-w-4xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-b border-[var(--border-default)] pb-4">
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'مواعيدي السريرية' : 'My Appointments'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'راجع زياراتك، وغيّر موعدها أو ألغِها.'
              : 'Review your visits, and reschedule or cancel them.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => appointmentsQuery.refetch()}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${appointmentsQuery.isFetching ? 'animate-spin' : ''}`} />}
            aria-label={t('actions.refresh')}
          >
            {t('actions.refresh')}
          </Button>
          <Link to="/appointments/book">
            <Button
              variant="primary"
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
            >
              {isAr ? 'حجز موعد جديد' : 'Book Appointment'}
            </Button>
          </Link>
        </div>
      </div>
      </ScrollAnimation>

      {/* Tabs */}
      <ScrollAnimation variant="fade-up" delay={100}>
      <Tabs value={activeTab} onValueChange={(val) => setActiveTab(val as TabKey)}>
        <TabsList className="grid w-full grid-cols-4 max-w-md">
          <TabsTrigger value="upcoming">{isAr ? 'القادمة' : 'Upcoming'}</TabsTrigger>
          <TabsTrigger value="past">{isAr ? 'السابقة' : 'Past'}</TabsTrigger>
          <TabsTrigger value="cancelled">{isAr ? 'الملغاة' : 'Cancelled'}</TabsTrigger>
          <TabsTrigger value="all">{isAr ? 'الكل' : 'All'}</TabsTrigger>
        </TabsList>
      </Tabs>
      </ScrollAnimation>

      {/* Data Boundary. No appointments: the tab's own message below, in the page's language (the boundary's
          own empty text is English only). The list isn't wrapped in a fade-in: a list taller than ten screens would
          never appear. Each card still fades in. */}
      <QueryBoundary
        query={appointmentsQuery}
        errorTitle={isAr ? 'فشل تحميل المواعيد' : 'Failed to load appointments'}
        isEmpty={() => false}
      >
        {(data) => {
          const filtered = filterAppointments(data.items, activeTab);

          if (filtered.length === 0) {
            return (
              <EmptyState
                icon={Calendar}
                title={
                  activeTab === 'upcoming'
                    ? (isAr ? 'لا توجد مواعيد قادمة' : 'No Upcoming Appointments')
                    : activeTab === 'cancelled'
                    ? (isAr ? 'لا توجد مواعيد ملغاة' : 'No Cancelled Appointments')
                    : activeTab === 'past'
                    ? (isAr ? 'لا توجد استشارات سابقة' : 'No Past Consultations')
                    : (isAr ? 'لم يتم العثور على مواعيد' : 'No Appointments Found')
                }
                description={
                  activeTab === 'upcoming'
                    ? (isAr ? 'ليس لديك أي مواعيد سريرية مجدولة حالياً.' : "You don't have any upcoming clinic visits scheduled right now.")
                    : (isAr ? 'لا توجد مواعيد تطابق معايير التصفية الحالية.' : 'No appointments match this filter criteria.')
                }
                action={
                  activeTab === 'upcoming'
                    ? {
                        label: isAr ? 'احجز موعدك الأول' : 'Book Your First Appointment',
                        onClick: () => navigate('/appointments/book'),
                      }
                    : undefined
                }
              />
            );
          }

          return (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {filtered.map((appointment, index) => (
                <ScrollAnimation
                  key={appointment.appointment_id}
                  variant="fade-up"
                  delay={index * 70}
                >
                  <AppointmentCard
                    appointment={appointment}
                    onCancel={(apt) => setCancellingAppointment(apt)}
                    onReschedule={(apt) => setReschedulingAppointment(apt)}
                  />
                </ScrollAnimation>
              ))}
            </div>
          );
        }}
      </QueryBoundary>

      {/* Cancel Dialog */}
      <CancelDialog
        appointment={cancellingAppointment}
        isOpen={Boolean(cancellingAppointment)}
        onClose={() => setCancellingAppointment(null)}
      />

      {/* Reschedule Flow */}
      <RescheduleFlow
        appointment={reschedulingAppointment}
        otherAppointments={appointmentsQuery.data?.items ?? []}
        isOpen={Boolean(reschedulingAppointment)}
        onClose={() => setReschedulingAppointment(null)}
      />
    </div>
  );
};

export default MyAppointmentsPage;
