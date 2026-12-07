import { z } from 'zod';

export const MedicalDocumentCategorySchema = z.enum([
  'laboratory',
  'imaging',
  'medication',
  'clinical_history',
]);
export const MedicalDocumentStatusSchema = z.enum([
  'uploaded',
  'processing',
  'needs_review',
  'validated',
  'failed',
]);
export const LabReviewStatusSchema = z.enum(['pending', 'verified', 'corrected', 'flagged']);
export const LabRangeStatusSchema = z.enum([
  'below_range',
  'within_range',
  'above_range',
  'unknown',
]);
export const ExplanationReviewStatusSchema = z.enum(['pending', 'approved', 'rejected']);

const nullableFiniteNumber = z.number().finite().nullable();

/** The classifier's suggestion. It sits beside the category chosen at upload and never replaces it. */
export const CategorySuggestionSchema = z.object({
  category: MedicalDocumentCategorySchema,
  source: z.enum(['rule', 'ai']),
  confidence: z.number().finite().min(0).max(1),
}).strict();

export const MedicalDocumentSchema = z.object({
  document_id: z.string().min(1),
  patient_id: z.string().min(1),
  file_name: z.string().min(1),
  size_bytes: z.number().int().nonnegative(),
  category: MedicalDocumentCategorySchema,
  status: MedicalDocumentStatusSchema,
  uploaded_at: z.string().datetime({ offset: true }),
  page_count: z.number().int().positive().nullable(),
  error_message: z.string().nullable(),
  suggestion: CategorySuggestionSchema.nullable().optional(),
}).strict();

export const ReviewValuesSchema = z.object({
  value_number: nullableFiniteNumber,
  unit: z.string().min(1).nullable(),
  low: nullableFiniteNumber,
  high: nullableFiniteNumber,
}).strict();

export const LabExtractionSchema = z.object({
  result_id: z.string().min(1),
  document_id: z.string().min(1),
  patient_id: z.string().min(1),
  test_name: z.string().min(1),
  canonical_test_key: z.string().min(1).nullable(),
  report_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
    const parsed = new Date(`${value}T00:00:00.000Z`);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
  }).nullable(),
  extracted: z.object({
    value_text: z.string(),
    value_number: nullableFiniteNumber,
    unit: z.string().min(1).nullable(),
  }).strict(),
  reference_range: z.object({
    low: nullableFiniteNumber,
    high: nullableFiniteNumber,
    text: z.string().nullable(),
  }).strict(),
  source_page: z.number().int().positive(),
  source_excerpt: z.string(),
  confidence: z.number().finite().min(0).max(1).nullable(),
  is_uncertain: z.boolean(),
  review: z.object({
    status: LabReviewStatusSchema,
    verified: ReviewValuesSchema.nullable(),
    flag_reason: z.string().nullable(),
    acknowledged_uncertain: z.boolean(),
    reviewed_by: z.string().nullable(),
    reviewed_at: z.string().datetime({ offset: true }).nullable(),
  }).strict(),
  version: z.number().int().positive(),
}).strict();

export const SourceSchema = z.object({
  document_id: z.string().min(1),
  title: z.string().min(1),
  organization: z.string().min(1),
  year: z.number().int(),
  page: z.number().int().positive().nullable(),
  topic: z.string().min(1),
  url: z.string().url().nullable(),
}).strict();

export const ValidatedObservationSchema = z.object({
  observation_id: z.string().min(1),
  patient_id: z.string().min(1),
  document_id: z.string().min(1),
  result_id: z.string().min(1),
  canonical_test_key: z.string().min(1),
  test_name: z.string().min(1),
  value_number: z.number().finite(),
  unit: z.string().min(1),
  low: nullableFiniteNumber,
  high: nullableFiniteNumber,
  observed_on: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  range_status: LabRangeStatusSchema,
}).strict();

export const ExplanationSchema = z.object({
  explanation_id: z.string().min(1),
  patient_id: z.string().min(1),
  document_id: z.string().min(1),
  language: z.enum(['en', 'ar']),
  text: z.string(),
  sources: z.array(SourceSchema),
  review_status: ExplanationReviewStatusSchema,
  reviewed_by: z.string().nullable(),
  reviewed_at: z.string().datetime({ offset: true }).nullable(),
}).strict();

export const DocumentFiltersSchema = z.object({
  patient_id: z.string().min(1).optional(),
  category: MedicalDocumentCategorySchema.optional(),
  status: MedicalDocumentStatusSchema.optional(),
  page: z.number().int().positive().optional(),
  page_size: z.number().int().positive().optional(),
}).strict();

export const DocumentListResponseSchema = z.object({
  items: z.array(MedicalDocumentSchema),
  total: z.number().int().nonnegative(),
}).strict();
export const LabExtractionListResponseSchema = z.object({
  items: z.array(LabExtractionSchema),
  total: z.number().int().nonnegative(),
}).strict();
export const ValidatedObservationsResponseSchema = z.object({
  items: z.array(ValidatedObservationSchema),
  total: z.number().int().nonnegative(),
}).strict();
export const LabTrendResponseSchema = z.object({
  canonical_test_key: z.string().min(1),
  items: z.array(ValidatedObservationSchema),
  total: z.number().int().nonnegative(),
}).strict();
export const ExplanationResponseSchema = ExplanationSchema.nullable();
export const ExplanationDecisionResponseSchema = z.object({
  explanation: ExplanationSchema,
}).strict();

export const ReviewSubmissionSchema = z.object({
  patient_id: z.string().min(1),
  result_id: z.string().min(1),
  expected_version: z.number().int().positive(),
  decision: z.enum(['verify', 'correct', 'flag']),
  edit: ReviewValuesSchema.nullable(),
  flag_reason: z.string().nullable(),
  acknowledge_uncertain: z.boolean(),
}).strict();
export const ExplanationGenerationRequestSchema = z.object({
  patient_id: z.string().min(1),
  document_id: z.string().min(1),
  language: z.enum(['en', 'ar']),
}).strict();
/** Same limit as the gateway (services/medical_records/explanations.py). */
export const MAX_EXPLANATION_TEXT_LENGTH = 4000;
export const ExplanationDecisionRequestSchema = z.object({
  explanation_id: z.string().min(1),
  decision: z.enum(['approve', 'reject', 'edit']),
  reason: z.string().nullable(),
  edited_text: z.string().trim().min(1).max(MAX_EXPLANATION_TEXT_LENGTH).optional(),
}).strict().refine((request) => (request.decision === 'edit') === (request.edited_text !== undefined), {
  path: ['edited_text'],
});

export type MedicalDocumentWire = z.infer<typeof MedicalDocumentSchema>;
export type LabExtractionWire = z.infer<typeof LabExtractionSchema>;
export type ValidatedObservationWire = z.infer<typeof ValidatedObservationSchema>;
export type ExplanationWire = z.infer<typeof ExplanationSchema>;
