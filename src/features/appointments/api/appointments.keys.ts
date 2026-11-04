import type { SlotsRequest, ListAppointmentsRequest } from '../models/appointment';

export const appointmentKeys = {
  all: ['appointments'] as const,
  lists: () => [...appointmentKeys.all, 'list'] as const,
  list: (params: ListAppointmentsRequest) => [...appointmentKeys.lists(), params] as const,
  slots: () => [...appointmentKeys.all, 'slots'] as const,
  slotSearch: (params: SlotsRequest) => [...appointmentKeys.slots(), params] as const,
};

