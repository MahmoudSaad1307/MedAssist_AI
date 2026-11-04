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

export interface AppointmentsApi {
  parseIntent(request: ParseIntentRequest): Promise<ParseIntentResponse>;
  listSlots(request: SlotsRequest): Promise<SlotsResponse>;
  createAppointment(request: CreateAppointmentRequest): Promise<Appointment>;
  listAppointments(request: ListAppointmentsRequest): Promise<ListAppointmentsResponse>;
  cancelAppointment(request: CancelAppointmentRequest): Promise<CancelAppointmentResponse>;
  rescheduleAppointment(request: RescheduleAppointmentRequest): Promise<Appointment>;
}

