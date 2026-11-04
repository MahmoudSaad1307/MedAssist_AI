import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { appointmentsApi } from './appointments.service';
import { appointmentKeys } from './appointments.keys';
import type {
  SlotsRequest,
  ListAppointmentsRequest,
  ParseIntentRequest,
  CreateAppointmentRequest,
  CancelAppointmentRequest,
  RescheduleAppointmentRequest,
} from '../models/appointment';

export function useSlots(params: SlotsRequest, enabled = true) {
  return useQuery({
    queryKey: appointmentKeys.slotSearch(params),
    queryFn: () => appointmentsApi.listSlots(params),
    enabled: enabled && Boolean(params.date_from && params.date_to),
    staleTime: 1000 * 60 * 2, // 2 minutes
  });
}

export function useAppointments(params: ListAppointmentsRequest) {
  return useQuery({
    queryKey: appointmentKeys.list(params),
    queryFn: () => appointmentsApi.listAppointments(params),
    staleTime: 1000 * 60 * 3,
  });
}

export function useParseIntent() {
  return useMutation({
    mutationFn: (req: ParseIntentRequest) => appointmentsApi.parseIntent(req),
  });
}

export function useCreateAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: CreateAppointmentRequest) => appointmentsApi.createAppointment(req),
    onSuccess: () => {
      // Invalidate appointment list and free slots
      void queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
    },
  });
}

export function useCancelAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: CancelAppointmentRequest) => appointmentsApi.cancelAppointment(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
    },
  });
}

export function useRescheduleAppointment() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: RescheduleAppointmentRequest) => appointmentsApi.rescheduleAppointment(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: appointmentKeys.all });
    },
  });
}

