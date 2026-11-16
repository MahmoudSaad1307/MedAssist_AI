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

