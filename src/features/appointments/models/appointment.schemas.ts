import { z } from 'zod';

export const AppointmentStatusSchema = z.enum(['booked', 'cancelled', 'completed', 'missed']);
export const TimeOfDaySchema = z.enum(['morning', 'afternoon', 'evening', 'any']);

export const SlotItemSchema = z.object({
  slot_id: z.string(),
  doctor_id: z.string(),
  doctor_name: z.string(),
  start: z.string(),
  end: z.string(),
});

export const AppointmentSchema = z.object({
  appointment_id: z.string(),
  patient_id: z.string(),
  doctor_id: z.string(),
  doctor_name: z.string(),
  start: z.string(),
  end: z.string(),
  status: AppointmentStatusSchema,
  reminder_at: z.string(),
});

// M1: appointments-parse-intent
export const ParseIntentRequestSchema = z.object({
  patient_id: z.string().min(1),
  text: z.string().min(1).max(300, 'Maximum 300 characters allowed'),
  language: z.enum(['ar', 'en']),
  today: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format must be YYYY-MM-DD'),
});

export const ParsedIntentSchema = z.object({
  action: z.literal('book'),
  date_from: z.string(),
  date_to: z.string(),
  time_of_day: TimeOfDaySchema,
  doctor_id: z.string().nullable(),
  specialty: z.string().nullable(),
});

export const IntentFollowUpSchema = z.object({
  missing: z.array(z.enum(['time_of_day', 'doctor'])),
  question: z.string(),
});

export const ParseIntentResponseSchema = z.object({
  intent: ParsedIntentSchema,
  summary_text: z.string(),
  confidence: z.number().min(0).max(1),
  follow_up: IntentFollowUpSchema.nullable().optional(),
});

// M2: appointments-slots
export const SlotsRequestSchema = z.object({
  date_from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  date_to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time_of_day: TimeOfDaySchema.optional().default('any'),
  doctor_id: z.string().nullable().optional(),
});

export const SlotsResponseSchema = z.object({
  items: z.array(SlotItemSchema),
  total: z.number(),
});

// M3: appointments-create
export const CreateAppointmentRequestSchema = z.object({
  patient_id: z.string().min(1),
  slot_id: z.string().min(1),
  reason_text: z.string().nullable().optional(),
});

// M4: appointments-list
export const ListAppointmentsRequestSchema = z.object({
  patient_id: z.string().min(1),
  status: AppointmentStatusSchema.nullable().optional(),
});

// M5: appointments-cancel
export const CancelAppointmentRequestSchema = z.object({
  appointment_id: z.string().min(1),
  patient_id: z.string().min(1),
});

export const CancelAppointmentResponseSchema = z.object({
  appointment_id: z.string(),
  status: z.literal('cancelled'),
});

// M6: appointments-reschedule
export const RescheduleAppointmentRequestSchema = z.object({
  appointment_id: z.string().min(1),
  patient_id: z.string().min(1),
  new_slot_id: z.string().min(1),
});

