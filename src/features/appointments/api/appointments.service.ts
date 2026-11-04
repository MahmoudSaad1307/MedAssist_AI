import type { AppointmentsApi } from './appointments.api';
import { appointmentsMockApi } from './appointments.mock';
import { appointmentsHttpApi } from './appointments.http';
import { executeApiCall } from '@/core/api/mock-runner';
import type {
  ParseIntentRequest,
  ParseIntentResponse,
  SlotsRequest,
  SlotsResponse,
  CreateAppointmentRequest,
  Appointment,
  ListAppointmentsRequest,
  ListAppointmentsResponse,
  CancelAppointmentRequest,
  CancelAppointmentResponse,
  RescheduleAppointmentRequest,
} from '../models/appointment';

export const appointmentsApi: AppointmentsApi = {
  parseIntent(request: ParseIntentRequest): Promise<ParseIntentResponse> {
    return executeApiCall(
      'M1',
      () => appointmentsMockApi.parseIntent(request),
      () => appointmentsHttpApi.parseIntent(request)
    );
  },

  listSlots(request: SlotsRequest): Promise<SlotsResponse> {
    return executeApiCall(
      'M2',
      () => appointmentsMockApi.listSlots(request),
      () => appointmentsHttpApi.listSlots(request)
    );
  },

  createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    return executeApiCall(
      'M3',
      () => appointmentsMockApi.createAppointment(request),
      () => appointmentsHttpApi.createAppointment(request)
    );
  },

  listAppointments(request: ListAppointmentsRequest): Promise<ListAppointmentsResponse> {
    return executeApiCall(
      'M4',
      () => appointmentsMockApi.listAppointments(request),
      () => appointmentsHttpApi.listAppointments(request)
    );
  },

  cancelAppointment(request: CancelAppointmentRequest): Promise<CancelAppointmentResponse> {
    return executeApiCall(
      'M5',
      () => appointmentsMockApi.cancelAppointment(request),
      () => appointmentsHttpApi.cancelAppointment(request)
    );
  },

  rescheduleAppointment(request: RescheduleAppointmentRequest): Promise<Appointment> {
    return executeApiCall(
      'M6',
      () => appointmentsMockApi.rescheduleAppointment(request),
      () => appointmentsHttpApi.rescheduleAppointment(request)
    );
  },
};

