import { z } from 'zod';

export const ReminderFormatSchema = z.enum(['text', 'visual', 'audio']);
export const ReminderStatusSchema = z.enum(['pending', 'sent', 'acknowledged', 'snoozed', 'dismissed']);
export const ReminderIconSchema = z.enum(['pill', 'calendar', 'heart', 'clipboard']);
export const ReminderTypeSchema = z.enum(['medication', 'appointment', 'followup', 'general']);
export const ReminderActionSchema = z.enum(['taken', 'snooze', 'dismiss', 'confirm']);
export const SnoozeMinutesSchema = z.union([
  z.literal(5),
  z.literal(10),
  z.literal(15),
  z.literal(30),
  z.literal(60),
]);

export const ReminderPreferencesSchema = z.object({
  patient_id: z.string().min(1),
  format: ReminderFormatSchema,
  times: z
    .array(z.string().regex(/^([01]\d|2[0-3]):([0-5]\d)$/, 'Must be in HH:MM format'))
    .min(1, 'At least 1 reminder time is required')
    .max(6, 'Maximum of 6 reminder times allowed')
    .refine((items) => new Set(items).size === items.length, {
      message: 'Duplicate times are not allowed',
    }),
  language: z.enum(['ar', 'en']),
  updated_at: z.string().nullable().optional(),
});

export const UpdatePreferencesRequestSchema = ReminderPreferencesSchema.omit({ updated_at: true });

export const ReminderItemSchema = z.object({
  reminder_id: z.string().min(1),
  type: ReminderTypeSchema,
  source_id: z.string().nullable(), // contract 0.3
  format: ReminderFormatSchema,
  scheduled_at: z.string(),
  status: ReminderStatusSchema,
  lock_screen_text: z.string(),
  title: z.string(),
  body_text: z.string(),
  icon: ReminderIconSchema,
  audio: z
    .object({
      url: z.string().url(),
      transcript: z.string(),
    })
    .nullable()
    .optional(),
  actions: z.array(ReminderActionSchema),
});

export const ListRemindersResponseSchema = z.object({
  items: z.array(ReminderItemSchema),
  total: z.number().int().nonnegative(),
});

export const AckReminderRequestSchema = z
  .object({
    reminder_id: z.string().min(1),
    patient_id: z.string().min(1),
    action: ReminderActionSchema,
    snooze_minutes: SnoozeMinutesSchema.nullable().optional(),
  })
  .refine(
    (data) => {
      if (data.action === 'snooze') {
        return Boolean(data.snooze_minutes);
      }
      return true;
    },
    {
      message: 'snooze_minutes is required when action is snooze',
      path: ['snooze_minutes'],
    }
  );

export const AckReminderResponseSchema = z.object({
  reminder_id: z.string().min(1),
  status: ReminderStatusSchema,
  snoozed_until: z.string().nullable().optional(),
});

