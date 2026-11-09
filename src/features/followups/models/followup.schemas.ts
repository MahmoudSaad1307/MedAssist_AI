import { z } from 'zod';

export const FollowupStatusSchema = z.enum(['pending', 'answered', 'expired']);
export const QuestionTypeSchema = z.enum(['choice', 'free']);
export const InputMethodSchema = z.enum(['choice', 'text', 'voice']);
export const TrendDirectionSchema = z.enum(['improving', 'same', 'worsening', 'unknown']);
export const ApprovalStatusSchema = z.enum(['draft', 'approved', 'rejected']);

export const QuestionChoiceSchema = z.object({
  value: z.string(),
  label: z.string(),
});

export const FollowupQuestionSchema = z.object({
  question_id: z.string(),
  text: z.string(),
  type: QuestionTypeSchema,
  choices: z.array(QuestionChoiceSchema).optional(),
});

export const FollowupCheckinSchema = z.object({
  followup_id: z.string(),
  visit_id: z.string(),
  status: FollowupStatusSchema,
  questions: z.array(FollowupQuestionSchema),
});

export const AnswerItemSchema = z.object({
  question_id: z.string(),
  input_method: InputMethodSchema,
  choice: z.string().nullable(),
  text: z.string().nullable(),
  audio_url: z.string().nullable(),
});

export const SubmitFollowupRequestSchema = z.object({
  followup_id: z.string(),
  patient_id: z.string(),
  language: z.enum(['ar', 'en']),
  answers: z.array(AnswerItemSchema).min(1),
});

export const SubmitFollowupResponseSchema = z.object({
  followup_id: z.string(),
  status: z.literal('answered'),
  confirmation_message: z.string(),
});

export const DoctorFollowupItemSchema = z.object({
  followup_id: z.string(),
  patient_id: z.string(),
  patient_name: z.string(),
  answered_at: z.string().nullable(),
  trend: TrendDirectionSchema,
  flagged: z.boolean(),
  flag_reason: z.string().nullable(),
  ai_summary: z.string().nullable(),
  approval_status: ApprovalStatusSchema,
});

export const ListDoctorFollowupsResponseSchema = z.object({
  items: z.array(DoctorFollowupItemSchema),
  total: z.number().int().nonnegative(),
});

