import React, { useState } from 'react';
import type { Appointment } from '../models/appointment';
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
import { AlertCircle, Trash2 } from 'lucide-react';
import { useCancelAppointment } from '../api/appointments.queries';
import { useToast } from '@/shared/ui/use-toast';
import { getErrorMessage } from '@/core/api/error-messages';

interface CancelDialogProps {
  appointment: Appointment | null;
  isOpen: boolean;
  onClose: () => void;
}

export const CancelDialog: React.FC<CancelDialogProps> = ({
  appointment,
  isOpen,
  onClose,
}) => {
  const { toast } = useToast();
  const cancelMutation = useCancelAppointment();
  const [errorText, setErrorText] = useState<string | null>(null);

  if (!appointment) return null;

  const handleConfirmCancel = async () => {
    setErrorText(null);
    try {
      await cancelMutation.mutateAsync({
        appointment_id: appointment.appointment_id,
        patient_id: appointment.patient_id,
      });

      toast.success(
        'Appointment Cancelled',
        `Appointment ${appointment.appointment_id} with ${appointment.doctor_name} has been cancelled and the slot has been freed.`
      );
      onClose();
    } catch (err: unknown) {
      const msg = getErrorMessage(err);
      setErrorText(msg);
      toast.error('Cancellation Failed', msg);
    }
  };

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 shrink-0">
              <Trash2 className="h-5 w-5" />
            </div>
            <div>
              <DialogTitle>Cancel Appointment?</DialogTitle>
              <DialogDescription>
                Appointment ID: <span className="font-mono">{appointment.appointment_id}</span>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <div className="space-y-3 text-xs sm:text-sm text-[var(--text-secondary)]">
          <p>
            Are you sure you want to cancel your visit with{' '}
            <strong className="text-[var(--text-primary)]">{appointment.doctor_name}</strong>?
          </p>
          <div className="rounded-xl bg-amber-500/10 p-3 text-xs text-amber-800 dark:text-amber-300 border border-amber-500/20">
            Per contract M5, your scheduled 24-hour reminder will be cancelled and the slot will be released back to the clinic schedule.
          </div>

          {errorText && (
            <div className="flex items-center gap-2 rounded-xl bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-400 border border-rose-500/20">
              <AlertCircle className="h-4 w-4 shrink-0" />
              <span>{errorText}</span>
            </div>
          )}
        </div>

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="secondary" disabled={cancelMutation.isPending}>
              Keep Appointment
            </Button>
          </DialogClose>
          <Button
            variant="danger"
            isLoading={cancelMutation.isPending}
            onClick={handleConfirmCancel}
          >
            Confirm Cancellation
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};

