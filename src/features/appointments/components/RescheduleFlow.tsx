import React, { useState } from 'react';
import type { Appointment, SlotItem } from '../models/appointment';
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
import { SlotPicker } from './SlotPicker';
import { useSlots, useRescheduleAppointment } from '../api/appointments.queries';
import { addDays, clinicToday } from '../models/clinic-dates';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';
import { AlertCircle, CalendarClock } from 'lucide-react';

/** How far ahead a visit can be moved: M2 searches at most 14 days. */
const RESCHEDULE_DAYS = 14;

interface RescheduleFlowProps {
  appointment: Appointment | null;
  isOpen: boolean;
  onClose: () => void;
}

export const RescheduleFlow: React.FC<RescheduleFlowProps> = ({
  appointment,
  isOpen,
  onClose,
}) => {
  const { toast } = useToast();
  const [selectedSlot, setSelectedSlot] = useState<SlotItem | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);

  // The same doctor's free slots for the next 14 days, counted from today in the clinic's time zone.
  // M2 only returns slots that haven't started, so today's past times are left out.
  const searchFrom = clinicToday();
  const { data: slotsData, isLoading: slotsLoading } = useSlots(
    {
      date_from: searchFrom,
      date_to: addDays(searchFrom, RESCHEDULE_DAYS - 1),
      time_of_day: 'any',
      doctor_id: appointment?.doctor_id || null,
    },
    isOpen
  );

  const rescheduleMutation = useRescheduleAppointment();

  if (!appointment) return null;

  const handleConfirmReschedule = async () => {
    if (!selectedSlot) return;
    setErrorText(null);

    try {
      await rescheduleMutation.mutateAsync({
        appointment_id: appointment.appointment_id,
        patient_id: appointment.patient_id,
        new_slot_id: selectedSlot.slot_id,
      });

      toast.success(
        'Appointment Rescheduled',
        `Successfully moved to ${selectedSlot.start.substring(0, 10)} at ${selectedSlot.start.substring(11, 16)} with ${selectedSlot.doctor_name}.`
      );
      onClose();
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      setErrorText(msg);
      toast.error('Reschedule Failed', msg);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-500/10 text-teal-600 dark:text-teal-400 shrink-0">
              <CalendarClock className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>Reschedule Appointment</DialogTitle>
              <DialogDescription>
                Select a new slot for {appointment.doctor_name}. The old slot will be freed automatically.
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-4 py-2">
          {slotsLoading ? (
            <div className="py-8 text-center text-xs text-[var(--text-muted)] animate-pulse">
              Finding alternative available slots...
            </div>
          ) : (
            <SlotPicker
              slots={slotsData?.items || []}
              selectedSlot={selectedSlot}
              onSelectSlot={setSelectedSlot}
              selectedDoctorId={appointment.doctor_id}
            />
          )}

          {errorText && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400 border border-rose-500/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary">Cancel</Button>
          </DialogClose>
          <Button
            variant="primary"
            disabled={!selectedSlot}
            isLoading={rescheduleMutation.isPending}
            onClick={handleConfirmReschedule}
          >
            Confirm New Slot
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

