import { apiClient } from '@/core/api/api-client';
import type { AppointmentsApi } from './appointments.api';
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

export const appointmentsHttpApi: AppointmentsApi = {
  parseIntent(request: ParseIntentRequest): Promise<ParseIntentResponse> {
    return apiClient.post<ParseIntentResponse>('/api/appointments/parse-intent', request);
  },

  listSlots(request: SlotsRequest): Promise<SlotsResponse> {
    return apiClient.get<SlotsResponse>('/api/appointments/slots', {
      params: {
        date_from: request.date_from,
        date_to: request.date_to,
        time_of_day: request.time_of_day || 'any',
        doctor_id: request.doctor_id || null,
      },
    });
  },

  createAppointment(request: CreateAppointmentRequest): Promise<Appointment> {
    return apiClient.post<Appointment>('/api/appointments', request);
  },

  listAppointments(request: ListAppointmentsRequest): Promise<ListAppointmentsResponse> {
    return apiClient.get<ListAppointmentsResponse>('/api/appointments', {
      params: {
        patient_id: request.patient_id,
        status: request.status || null,
      },
    });
  },

  cancelAppointment(request: CancelAppointmentRequest): Promise<CancelAppointmentResponse> {
    return apiClient.delete<CancelAppointmentResponse>(`/api/appointments/${request.appointment_id}`, {
      body: JSON.stringify({ patient_id: request.patient_id }),
    });
  },

  rescheduleAppointment(request: RescheduleAppointmentRequest): Promise<Appointment> {
    return apiClient.put<Appointment>(`/api/appointments/${request.appointment_id}`, {
      patient_id: request.patient_id,
      new_slot_id: request.new_slot_id,
    });
  },
};

