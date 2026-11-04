import { z } from 'zod';

export const RelevanceLabelSchema = z.enum(['high', 'medium', 'low']);
export const DocumentPipelineStatusSchema = z.enum([
  'uploaded',
  'extracting',
  'chunking',
  'embedding',
  'stored',
  'failed',
]);

export const DocumentSourceSchema = z.object({
  document_id: z.string(),
  title: z.string(),
  organization: z.string(),
  year: z.number().int(),
  page: z.number().int().nullable().optional(),
  topic: z.string(),
  url: z.string().url().nullable().optional(),
});

export const PassageItemSchema = z.object({
  chunk_id: z.string(),
  text: z.string(),
  score: z.number().min(0).max(1),
  relevance_label: RelevanceLabelSchema,
  source: DocumentSourceSchema,
});

export const KnowledgeSearchRequestSchema = z.object({
  query: z.string().min(1, 'Search query cannot be empty').max(500, 'Max query length is 500 characters'),
  language: z.enum(['ar', 'en']),
  filters: z.object({
    organization: z.string().nullable().optional(),
    topic: z.string().nullable().optional(),
    year_from: z.number().int().nullable().optional(),
  }),
  top_k: z.number().int().min(1).max(10).optional().default(5),
});

export const KnowledgeSearchResponseSchema = z.object({
  query: z.string(),
  answerable: z.boolean(),
  message: z.string().nullable(),
  results: z.array(PassageItemSchema),
  total: z.number().int().nonnegative(),
});

export const CreateDocumentRequestSchema = z.object({
  file_url: z.string().url(),
  original_filename: z.string().min(1),
  title: z.string().min(1, 'Title is required'),
  organization: z.string().min(1, 'Organization is required'),
  year: z.number().int().min(1900).max(2100),
  topic: z.string().min(1, 'Topic is required'),
  language: z.enum(['ar', 'en']),
  uploaded_by: z.string().min(1),
});

export const KnowledgeDocumentSchema = z.object({
  document_id: z.string(),
  title: z.string(),
  organization: z.string(),
  year: z.number().int(),
  topic: z.string(),
  language: z.enum(['ar', 'en']),
  status: DocumentPipelineStatusSchema,
  chunk_count: z.number().int().nonnegative(),
  error_message: z.string().nullable().optional(),
  uploaded_at: z.string(),
});

export const ListDocumentsResponseSchema = z.object({
  items: z.array(KnowledgeDocumentSchema),
  total: z.number().int().nonnegative(),
});

