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
import { MOCK_SLOTS, INITIAL_APPOINTMENTS } from '../mocks/appointments.data';
import { ApiError } from '@/core/api/api-error';

const MOCK_DOCTOR_NAMES: Array<[string, string[]]> = [
  ['doc_003', ['tarek', 'طارق']],
  ['doc_004', ['sarah', 'سارة']],
  ['doc_005', ['ahmed', 'أحمد']],
  ['doc_006', ['nada', 'ندى']],
  ['doc_007', ['karim', 'كريم']],
];

const MOCK_SPECIALTY_WORDS: Array<[string, string[]]> = [
  ['Cardiology', ['cardiolog', 'heart doctor', 'دكتور قلب']],
  ['Endocrinology & Diabetes', ['endocrinolog', 'diabetes doctor', 'دكتور سكر']],
  ['Internal Medicine', ['internist', 'internal medicine', 'باطنة']],
  ['Pulmonology', ['pulmonolog', 'chest doctor', 'دكتور صدر']],
  ['Pediatrics', ['pediatric', "children's doctor", 'دكتور أطفال']],
];

const MOCK_TIME_WORDS = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening', any: 'any time' },
  ar: { morning: 'صباحاً', afternoon: 'بعد الظهر', evening: 'مساءً', any: 'أي وقت' },
} as const;

// Mutable in-memory store for interactive mock session
let appointmentsStore: Appointment[] = [...INITIAL_APPOINTMENTS];
const bookedSlotIds = new Set<string>(['slot_20261110_0900_doc_003']);

export const appointmentsMockApi: AppointmentsApi = {
  async parseIntent(req: ParseIntentRequest): Promise<ParseIntentResponse> {
    if (!req.text || req.text.trim().length === 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'text is required');
    }

    if (req.text.length > 300) {
      throw new ApiError(400, 'INVALID_INPUT', 'text must not exceed 300 characters');
    }

    const lower = req.text.toLowerCase();

    // Determine time of day from text
    let timeOfDay: 'morning' | 'afternoon' | 'evening' | 'any' = 'morning';
    if (lower.includes('afternoon') || lower.includes('مساء') || lower.includes('بعد الظهر')) {
      timeOfDay = 'afternoon';
    } else if (lower.includes('evening') || lower.includes('سهرة')) {
      timeOfDay = 'evening';
    } else if (lower.includes('any') || lower.includes('أي وقت')) {
      timeOfDay = 'any';
    }

    // A doctor only when the patient names one, a specialty only when they ask for a kind of doctor (contract M1).
    // The same doctors and specialty names as Mazen's service and the clinic pages.
    const doctorId = MOCK_DOCTOR_NAMES.find(([, names]) => names.some((name) => lower.includes(name)))?.[0] ?? null;
    const specialty = MOCK_SPECIALTY_WORDS.find(([, words]) => words.some((word) => lower.includes(word)))?.[0] ?? null;

    // The summary says the part of the day the mock understood, like the real M1.
    const isArabic = req.language === 'ar';
    const summaryText = isArabic
      ? `من الإثنين 9 نوفمبر إلى الأحد 15 نوفمبر، ${MOCK_TIME_WORDS.ar[timeOfDay]}`
      : `Mon 9 Nov to Sun 15 Nov, ${MOCK_TIME_WORDS.en[timeOfDay]}`;

    return {
      intent: {
        action: 'book',
        date_from: '2026-11-09',
        date_to: '2026-11-15',
        time_of_day: timeOfDay,
        doctor_id: doctorId,
        specialty,
      },
      summary_text: summaryText,
      confidence: 0.88,
    };
  },

  async listSlots(req: SlotsRequest): Promise<SlotsResponse> {
    const fromDate = new Date(req.date_from);
    const toDate = new Date(req.date_to);

    if (toDate < fromDate) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'date_to must be after date_from');
    }

    // Contract constraint: max 14 days
    const diffDays = Math.ceil((toDate.getTime() - fromDate.getTime()) / (1000 * 3600 * 24));
    if (diffDays > 14) {
      throw new ApiError(400, 'INVALID_DATE_RANGE', 'Date range cannot exceed 14 days');
    }

    // Filter available slots
    let slots = MOCK_SLOTS.filter((s) => !bookedSlotIds.has(s.slot_id));

    if (req.doctor_id) {
      slots = slots.filter((s) => s.doctor_id === req.doctor_id);
    }

    if (req.time_of_day && req.time_of_day !== 'any') {
      slots = slots.filter((s) => {
        const hour = parseInt(s.start.substring(11, 13), 10);
        if (req.time_of_day === 'morning') return hour < 12;
        if (req.time_of_day === 'afternoon') return hour >= 12 && hour < 17;
        if (req.time_of_day === 'evening') return hour >= 17;
        return true;
      });
    }

    // Sorted by start earliest first
    slots.sort((a, b) => a.start.localeCompare(b.start));

    return {
      items: slots,
      total: slots.length,
    };
  },

  async createAppointment(req: CreateAppointmentRequest): Promise<Appointment> {
    if (!req.slot_id) {
      throw new ApiError(400, 'INVALID_INPUT', 'slot_id is required');
    }

    if (bookedSlotIds.has(req.slot_id)) {
      throw new ApiError(409, 'SLOT_TAKEN', 'Slot already taken by another patient');
    }

    const slot = MOCK_SLOTS.find((s) => s.slot_id === req.slot_id);
    if (!slot) {
      throw new ApiError(404, 'SLOT_NOT_FOUND', 'Slot does not exist');
    }

    // Mark as booked
    bookedSlotIds.add(slot.slot_id);

    // Compute reminder_at: 24h before appointment
    const startDate = new Date(slot.start);
    const reminderDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
    const reminderAt = reminderDate.toISOString().replace('.000Z', '+02:00');

    const newAppointment: Appointment = {
      appointment_id: `apt_${(appointmentsStore.length + 1).toString().padStart(4, '0')}`,
      patient_id: req.patient_id,
      doctor_id: slot.doctor_id,
      doctor_name: slot.doctor_name,
      start: slot.start,
      end: slot.end,
      status: 'booked',
      reminder_at: reminderAt,
    };

    appointmentsStore = [newAppointment, ...appointmentsStore];
    return newAppointment;
  },

  async listAppointments(req: ListAppointmentsRequest): Promise<ListAppointmentsResponse> {
    let filtered = appointmentsStore.filter((a) => a.patient_id === req.patient_id);

    if (req.status) {
      filtered = filtered.filter((a) => a.status === req.status);
    }

    // Sort by start earliest first
    filtered.sort((a, b) => a.start.localeCompare(b.start));

    return {
      items: filtered,
      total: filtered.length,
    };
  },

  async cancelAppointment(req: CancelAppointmentRequest): Promise<CancelAppointmentResponse> {
    const apt = appointmentsStore.find((a) => a.appointment_id === req.appointment_id);
    if (!apt) {
      throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    }

    if (apt.status === 'cancelled') {
      throw new ApiError(409, 'ALREADY_CANCELLED', 'Appointment is already cancelled');
    }

    if (apt.status === 'completed') {
      throw new ApiError(409, 'APPOINTMENT_NOT_EDITABLE', 'Past or completed appointment cannot be cancelled');
    }

    apt.status = 'cancelled';
    return {
      appointment_id: apt.appointment_id,
      status: 'cancelled',
    };
  },

  async rescheduleAppointment(req: RescheduleAppointmentRequest): Promise<Appointment> {
    const apt = appointmentsStore.find((a) => a.appointment_id === req.appointment_id);
    if (!apt) {
      throw new ApiError(404, 'APPOINTMENT_NOT_FOUND', 'Appointment not found');
    }

    if (apt.status === 'cancelled' || apt.status === 'completed') {
      throw new ApiError(409, 'APPOINTMENT_NOT_EDITABLE', 'Cannot reschedule inactive appointment');
    }

    const newSlot = MOCK_SLOTS.find((s) => s.slot_id === req.new_slot_id);
    if (!newSlot) {
      throw new ApiError(404, 'SLOT_NOT_FOUND', 'New slot not found');
    }

    if (bookedSlotIds.has(req.new_slot_id)) {
      throw new ApiError(409, 'SLOT_TAKEN', 'New slot is already taken');
    }

    // Free old slot if any and book new slot
    bookedSlotIds.add(newSlot.slot_id);

    const startDate = new Date(newSlot.start);
    const reminderDate = new Date(startDate.getTime() - 24 * 60 * 60 * 1000);
    const reminderAt = reminderDate.toISOString().replace('.000Z', '+02:00');

    apt.doctor_id = newSlot.doctor_id;
    apt.doctor_name = newSlot.doctor_name;
    apt.start = newSlot.start;
    apt.end = newSlot.end;
    apt.reminder_at = reminderAt;

    return apt;
  },
};
