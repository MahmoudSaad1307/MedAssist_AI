import React, { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import ScrollAnimation from '@/shared/ui/ScrollAnimation';
import { Stepper, type StepItem } from '@/shared/ui/Stepper';
import { QueryBoundary } from '@/shared/ui/QueryBoundary';
import { Button } from '@/shared/ui/Button';
import { IntentForm } from '../components/IntentForm';
import { IntentConfirm } from '../components/IntentConfirm';
import { SlotPicker } from '../components/SlotPicker';
import { BookingConfirm } from '../components/BookingConfirm';
import { BookingSuccess } from '../components/BookingSuccess';
import { useSlots } from '../api/appointments.queries';
import { useBookingDoctors, doctorsForSpecialty, type BookingDoctor } from '../models/doctor-directory';
import { requestedMinutes } from '../models/best-slots';
import type {
  ParseIntentResponse,
  ParsedIntent,
  SlotItem,
  Appointment,
  TimeOfDay,
} from '../models/appointment';

const BookAppointmentPage: React.FC = () => {
  const { i18n } = useTranslation('common');
  const isAr = i18n.language === 'ar';
  const { data: bookingDoctors = [] } = useBookingDoctors();
  const [searchParams] = useSearchParams();
  const preselectedDoctorId = searchParams.get('doctor');
  const [currentStep, setCurrentStep] = useState(0);

  const bookingSteps: StepItem[] = isAr
    ? [
        { id: 'when', title: 'الموعد المطلوب', description: 'طلبك' },
        { id: 'confirm-intent', title: 'تأكيد الطلب', description: 'مراجعة المواعيد' },
        { id: 'slots', title: 'اختيار الموعد', description: 'تحديد الوقت' },
        { id: 'finalize', title: 'تأكيد الحجز', description: 'الملخص النهائي' },
      ]
    : [
        { id: 'when', title: 'Tell us when', description: 'Your request' },
        { id: 'confirm-intent', title: 'Confirm', description: 'Review Dates' },
        { id: 'slots', title: 'Pick a slot', description: 'Choose Time' },
        { id: 'finalize', title: 'Complete', description: 'Summary' },
      ];

  // Flow State
  const [rawText, setRawText] = useState('');
  const [parsedData, setParsedData] = useState<ParseIntentResponse | null>(null);
  const [confirmedIntent, setConfirmedIntent] = useState<ParsedIntent | null>(null);
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [createdAppointment, setCreatedAppointment] = useState<Appointment | null>(null);
  // The doctors with the specialty the patient asked for (M1 intent.specialty), if any.
  const [specialtyDoctors, setSpecialtyDoctors] = useState<BookingDoctor[]>([]);

  // Filter overrides for SlotPicker
  const [slotFilters, setSlotFilters] = useState<{
    doctor_id: string | null;
    time_of_day: TimeOfDay;
  }>({
    doctor_id: preselectedDoctorId,
    time_of_day: 'any',
  });

  // Query for slots (active when we reach step 2)
  const slotsQuery = useSlots(
    {
      date_from: confirmedIntent?.date_from || '',
      date_to: confirmedIntent?.date_to || '',
      doctor_id: slotFilters.doctor_id ?? confirmedIntent?.doctor_id ?? undefined,
      time_of_day: slotFilters.time_of_day !== 'any' ? slotFilters.time_of_day : confirmedIntent?.time_of_day,
    },
    currentStep === 2 && Boolean(confirmedIntent)
  );

  // Step 1 Complete
  const handleIntentParsed = (result: ParseIntentResponse, input: string) => {
    setParsedData(result);
    setRawText(input);
    // The contract keeps doctor_id for a doctor the patient named, so the page picks the doctor for a specialty
    // itself. A doctor named in the text comes first, then the specialty's only doctor, then the doctor in the link.
    const doctorsWithSpecialty = doctorsForSpecialty(result.intent.specialty, bookingDoctors);
    setSpecialtyDoctors(doctorsWithSpecialty);
    const onlySpecialtyDoctor = doctorsWithSpecialty.length === 1 ? doctorsWithSpecialty[0]?.id : undefined;
    const mergedIntent = {
      ...result.intent,
      doctor_id: result.intent.doctor_id ?? onlySpecialtyDoctor ?? preselectedDoctorId,
    };
    setConfirmedIntent(mergedIntent);
    setSlotFilters({
      doctor_id: mergedIntent.doctor_id,
      time_of_day: mergedIntent.time_of_day,
    });
    setCurrentStep(1);
  };

  // Step 2 Complete
  const handleIntentConfirmed = (intent: ParsedIntent) => {
    setConfirmedIntent(intent);
    setSlotFilters({
      doctor_id: intent.doctor_id,
      time_of_day: intent.time_of_day,
    });
    setSelectedSlot(null);
    setCurrentStep(2);
  };

  // Step 2 shortcut: one of the best slots was picked, so go straight to confirming it
  const handleBestSlotPicked = (slot: SlotItem, intent: ParsedIntent) => {
    setConfirmedIntent(intent);
    setSlotFilters({
      doctor_id: intent.doctor_id,
      time_of_day: intent.time_of_day,
    });
    setSelectedSlot(slot);
    setCurrentStep(3);
  };

  // Step 3: Slot selected
  const handleSlotSelected = (slot: SlotItem) => {
    setSelectedSlot(slot);
  };

  const handleProceedToConfirm = () => {
    if (selectedSlot) {
      setCurrentStep(3);
    }
  };

  // Step 4 Complete
  const handleBookingSuccess = (appointment: Appointment) => {
    setCreatedAppointment(appointment);
  };

  const handleResetFlow = () => {
    setCurrentStep(0);
    setRawText('');
    setParsedData(null);
    setConfirmedIntent(null);
    setSelectedSlot(null);
    setCreatedAppointment(null);
    setSpecialtyDoctors([]);
  };

  return (
    <div className="space-y-8 max-w-4xl mx-auto">
      {/* Header */}
      <ScrollAnimation variant="fade-down" delay={0}>
      <div className="flex items-center gap-3 border-b border-[var(--border-default)] pb-4">
        <Link
          to="/appointments"
          className="rounded-lg p-2 text-[var(--text-secondary)] hover:bg-[var(--surface-subtle)] hover:text-[var(--text-primary)] focus-ring"
          aria-label={isAr ? 'العودة إلى المواعيد' : 'Back to appointments'}
        >
          <ArrowLeft className="h-5 w-5 rtl:rotate-180" />
        </Link>
        <div>
          <h1 className="text-xl font-bold text-[var(--text-primary)]">
            {isAr ? 'حجز موعد سريري' : 'Book an Appointment'}
          </h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAr
              ? 'حجز بمساعدة الذكاء الاصطناعي. تراجع كل شيء قبل تأكيد الحجز.'
              : 'AI-assisted booking. You review everything before it is booked.'}
          </p>
        </div>
      </div>
      </ScrollAnimation>

      {/* Stepper Header (hidden once finished with success) */}
      <ScrollAnimation variant="fade-up" delay={100}>
      {!createdAppointment && (
        <div className="overflow-x-auto py-2">
          <Stepper steps={bookingSteps} currentStepIndex={currentStep} className="max-w-2xl mx-auto" />
        </div>
      )}
      </ScrollAnimation>

      {/* Content per Step */}
      <ScrollAnimation key={currentStep} variant="fade-up" delay={150}>
      <div className="pt-2">
        {createdAppointment ? (
          <BookingSuccess appointment={createdAppointment} onBookAnother={handleResetFlow} />
        ) : (
          <>
            {currentStep === 0 && (
              <IntentForm
                onSuccess={handleIntentParsed}
                initialText={rawText}
                doctorChosen={Boolean(preselectedDoctorId)}
              />
            )}

            {currentStep === 1 && parsedData && confirmedIntent && (
              <IntentConfirm
                parsedData={parsedData}
                initialIntent={confirmedIntent}
                rawText={rawText}
                preferredMinutes={requestedMinutes(parsedData.summary_text)}
                specialtyDoctors={specialtyDoctors}
                onConfirm={handleIntentConfirmed}
                onBack={() => setCurrentStep(0)}
                onPickSlot={handleBestSlotPicked}
              />
            )}

            {currentStep === 2 && (
              <div className="space-y-6 max-w-2xl mx-auto">
                <div className="flex items-center justify-between">
                  <div className="space-y-0.5 text-start">
                    <h2 className="text-lg font-bold text-[var(--text-primary)]">
                      {isAr ? 'الخطوة 3: اختر موعداً متاحاً' : 'Step 3: Select an Available Slot'}
                    </h2>
                    <p className="text-xs text-[var(--text-secondary)]">
                      {isAr ? 'اختر الطبيب والوقت الأنسب لجدولك' : 'Pick a doctor and time that best fits your schedule'}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setCurrentStep(1)}
                  >
                    {isAr ? 'تغيير معايير البحث' : 'Change Search Criteria'}
                  </Button>
                </div>

                {/* No free times: SlotPicker says so in the page's language and keeps its filters, so the patient
                    can widen the search here (the boundary's own empty text is English only). */}
                <QueryBoundary
                  query={slotsQuery}
                  errorTitle={isAr ? 'تعذر تحميل المواعيد المتاحة' : 'Unable to load appointments'}
                  isEmpty={() => false}
                >
                  {(data) => (
                    <SlotPicker
                      slots={data.items}
                      selectedSlot={selectedSlot}
                      onSelectSlot={handleSlotSelected}
                      selectedDoctorId={slotFilters.doctor_id}
                      selectedTimeOfDay={slotFilters.time_of_day}
                      onFilterChange={setSlotFilters}
                    />
                  )}
                </QueryBoundary>

                {/* Continue button */}
                <div className="flex items-center justify-between pt-4 border-t border-[var(--border-default)]">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCurrentStep(1)}
                    leftIcon={<ArrowLeft className="h-4 w-4 rtl:rotate-180" />}
                  >
                    {isAr ? 'العودة لمراجعة الطلب' : 'Back to Intent Review'}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    disabled={!selectedSlot}
                    onClick={handleProceedToConfirm}
                  >
                    {isAr ? 'متابعة إلى تأكيد الحجز' : 'Continue to Confirmation'}
                  </Button>
                </div>
              </div>
            )}

            {currentStep === 3 && selectedSlot && (
              <BookingConfirm
                slot={selectedSlot}
                onSuccess={handleBookingSuccess}
                onBackToSlots={() => setCurrentStep(2)}
              />
            )}
          </>
        )}
      </div>
      </ScrollAnimation>
    </div>
  );
};

export default BookAppointmentPage;
