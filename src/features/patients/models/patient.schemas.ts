import { z } from 'zod';

export const registerPatientSchema = z.object({
  full_name: z
    .string()
    .trim()
    .min(2, 'Full name must be at least 2 characters')
    .max(120, 'Full name cannot exceed 120 characters'),
  date_of_birth: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date of birth must be in YYYY-MM-DD format'),
  gender: z.enum(['male', 'female', 'other']),
  phone: z.string().trim().max(30).optional().or(z.literal('')),
  email: z.string().trim().email('Invalid email address').optional().or(z.literal('')),
  language: z.enum(['ar', 'en']),
  address: z.string().trim().max(200).optional().or(z.literal('')),
});

export type RegisterPatientFormValues = z.infer<typeof registerPatientSchema>;

const optionalDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be in YYYY-MM-DD format')
  .optional()
  .or(z.literal(''));

export const addHistorySchema = z.object({
  condition: z.string().trim().min(2, 'Condition is required').max(200),
  diagnosed_on: optionalDateSchema,
  status: z.enum(['active', 'managed', 'resolved']),
  notes: z.string().trim().max(500).optional().or(z.literal('')),
});

export type AddHistoryFormValues = z.infer<typeof addHistorySchema>;

export const addMedicationSchema = z.object({
  name: z.string().trim().min(2, 'Medication name is required').max(150),
  dose: z.string().trim().min(1, 'Dose is required').max(80),
  frequency: z.string().trim().min(1, 'Frequency is required').max(120),
  since: optionalDateSchema,
  instructions: z.string().trim().max(500).optional().or(z.literal('')),
});

export type AddMedicationFormValues = z.infer<typeof addMedicationSchema>;

export const addVisitSchema = z.object({
  reason: z.string().trim().min(2, 'Visit reason is required').max(200),
  summary_text: z.string().trim().max(2000).optional().or(z.literal('')),
});

export type AddVisitFormValues = z.infer<typeof addVisitSchema>;

