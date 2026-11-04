import { z } from 'zod';

export const ReviewStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export const AudienceSchema = z.enum(['patient', 'doctor']);
export const ContentLanguageSchema = z.enum(['ar', 'en']);

const DocumentSourceSchema = z.object({
  document_id: z.string(),
  title: z.string(),
  organization: z.string(),
  year: z.number().int(),
  page: z.number().int().nullable(),
  topic: z.string(),
  url: z.string().url().nullable(),
});

export const EducationContentSummarySchema = z.object({
  content_id: z.string(),
  topic: z.string(),
  language: ContentLanguageSchema,
  title: z.string(),
  review_status: ReviewStatusSchema,
  updated_at: z.string().datetime({ offset: true }),
});

export const EducationContentSchema = z.object({
  content_id: z.string(),
  topic: z.string(),
  language: ContentLanguageSchema,
  title: z.string(),
  text: z.string(),
  caption: z.string().nullable(),
  image: z.object({ url: z.string(), alt_text: z.string() }).nullable(),
  audio: z.object({ url: z.string().nullable(), transcript: z.string() }),
  sources: z.array(DocumentSourceSchema).min(1),
  review_status: ReviewStatusSchema,
  reviewed_by: z.string().nullable(),
  reviewed_at: z.string().datetime({ offset: true }).nullable(),
  translations: z.array(
    z.object({ language: ContentLanguageSchema, content_id: z.string() })
  ),
  updated_at: z.string().datetime({ offset: true }),
});

export const ListContentRequestSchema = z.object({
  audience: AudienceSchema,
  topic: z.string().nullable(),
  language: ContentLanguageSchema.nullable(),
});

export const GenerateContentRequestSchema = z.object({
  topic: z.string().min(1).max(200),
  languages: z.array(ContentLanguageSchema).min(1),
  requested_by: z.string().min(1),
});

export const ApprovalRequestSchema = z.object({
  entity_type: z.enum(['education_content', 'followup_summary']),
  entity_id: z.string().min(1),
  decision: z.enum(['approve', 'edit', 'reject']),
  reviewer_id: z.string().min(1),
  edited_fields: z.record(z.string()).nullable(),
  reason: z.string().nullable(),
});

