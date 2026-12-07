import type { infer as ZodInfer } from 'zod';
import type {
  CategorySuggestionSchema,
  ExplanationSchema,
  LabExtractionSchema,
  MedicalDocumentSchema,
  SourceSchema,
  ValidatedObservationSchema,
} from './medical-records.schemas';

export type MedicalDocumentCategory = 'laboratory' | 'imaging' | 'medication' | 'clinical_history';
export type MedicalDocumentStatus = 'uploaded' | 'processing' | 'needs_review' | 'validated' | 'failed';
export type LabReviewStatus = 'pending' | 'verified' | 'corrected' | 'flagged';
export type LabRangeStatus = 'below_range' | 'within_range' | 'above_range' | 'unknown';
export type ExplanationReviewStatus = 'pending' | 'approved' | 'rejected';

export type MedicalDocument = ZodInfer<typeof MedicalDocumentSchema>;
export type CategorySuggestion = ZodInfer<typeof CategorySuggestionSchema>;
export type LabExtraction = ZodInfer<typeof LabExtractionSchema>;
export type ValidatedObservation = ZodInfer<typeof ValidatedObservationSchema>;
export type Explanation = ZodInfer<typeof ExplanationSchema>;
export type Source = ZodInfer<typeof SourceSchema>;

export interface LabReferenceRange {
  low: number | null;
  high: number | null;
  text: string | null;
}

export interface ReviewValues {
  value_number: number | null;
  unit: string | null;
  low: number | null;
  high: number | null;
}

export interface LabExtractionEdit {
  value_number: number | null;
  unit: string | null;
  low: number | null;
  high: number | null;
}

export interface VerifyOptions {
  acknowledgeUncertain: boolean;
}

export interface DocumentFilters {
  patient_id?: string;
  category?: MedicalDocumentCategory;
  status?: MedicalDocumentStatus;
  page?: number;
  page_size?: number;
}

export interface DocumentListResponse {
  items: MedicalDocument[];
  total: number;
}

export interface UploadDocumentInput {
  file: File;
  patient_id: string;
  category?: MedicalDocumentCategory;
  on_progress?: (progress: number) => void;
  signal?: AbortSignal;
}

export interface ReviewSubmission {
  patient_id: string;
  result_id: string;
  expected_version: number;
  decision: 'verify' | 'correct' | 'flag';
  edit: LabExtractionEdit | null;
  flag_reason: string | null;
  acknowledge_uncertain: boolean;
}

export interface ExplanationGenerationRequest {
  patient_id: string;
  document_id: string;
  language: 'en' | 'ar';
}

export interface ExplanationDecisionRequest {
  explanation_id: string;
  decision: 'approve' | 'reject' | 'edit';
  reason: string | null;
  /** Only with 'edit': replaces the draft text and approves it in one step. */
  edited_text?: string;
}

export interface ExplanationDecisionResponse {
  explanation: Explanation;
}

export interface ValidatedObservationsResponse {
  items: ValidatedObservation[];
  total: number;
}

export interface LabTrendResponse {
  canonical_test_key: string;
  items: ValidatedObservation[];
  total: number;
}

// Compatibility types retained while the document/review screens migrate to the frozen wire model.
export type LabResultReviewStatus = 'pending-review' | 'validated' | 'flagged';
export type LegacyLabRangeStatus = 'below-range' | 'within-range' | 'above-range';
export interface ReferenceRange {
  low: number;
  high: number;
}
export interface ExtractedLabResult {
  resultId: string;
  documentId: string;
  testName: string;
  extractedValue: number;
  verifiedValue?: number;
  unit: string;
  referenceRange: ReferenceRange;
  sourceExcerpt: string;
  sourcePage: number;
  observedAt: string;
  reviewStatus: LabResultReviewStatus;
}
export interface LabTrendPoint {
  date: string;
  value: number;
}
export interface LabTrend {
  testName: string;
  unit: string;
  referenceRange: ReferenceRange;
  points: LabTrendPoint[];
  sourceLabel: string;
}

export function getLabRangeStatus(value: number, range: ReferenceRange): LegacyLabRangeStatus {
  if (value < range.low) return 'below-range';
  if (value > range.high) return 'above-range';
  return 'within-range';
}
