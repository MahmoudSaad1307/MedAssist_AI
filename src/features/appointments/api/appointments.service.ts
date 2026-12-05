import type { AppointmentsApi } from './appointments.api';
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

function run<T>(endpointId: string, mock: (api: AppointmentsApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
  if (!__MOCKS_ENABLED__) {
    return http();
  }
  return executeApiCall(endpointId, async () => {
    const { appointmentsMockApi } = await import('./appointments.mock');
    return mock(appointmentsMockApi);
  }, http);
}

export const appointmentsApi: AppointmentsApi = {
  parseIntent(request: ParseIntentRequest): Promise<ParseIntentResponse> {
    return run('M1', (api) => api.parseIntent(request), () => appointmentsHttpApi.parseIntent(request));
  },

  listSlots(request: SlotsRequest): Promise<SlotsResponse> {
    return run('M2', (api) => api.listSlots(request), () => appointmentsHttpApi.listSlots(request));
  },

  createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    return run('M3', (api) => api.createAppointment(request), () => appointmentsHttpApi.createAppointment(request));
  },

  listAppointments(request: ListAppointmentsRequest): Promise<ListAppointmentsResponse> {
    return run('M4', (api) => api.listAppointments(request), () => appointmentsHttpApi.listAppointments(request));
  },

  cancelAppointment(request: CancelAppointmentRequest): Promise<CancelAppointmentResponse> {
    return run('M5', (api) => api.cancelAppointment(request), () => appointmentsHttpApi.cancelAppointment(request));
  },

  rescheduleAppointment(request: RescheduleAppointmentRequest): Promise<Appointment> {
    return run('M6', (api) => api.rescheduleAppointment(request), () => appointmentsHttpApi.rescheduleAppointment(request));
  },
};
