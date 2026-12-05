import type {
  DocumentFilters,
  DocumentListResponse,
  Explanation,
  ExplanationDecisionRequest,
  ExplanationDecisionResponse,
  ExplanationGenerationRequest,
  LabExtraction,
  LabTrendResponse,
  MedicalDocument,
  ReviewSubmission,
  UploadDocumentInput,
  ValidatedObservationsResponse,
} from '../models/medical-records';

export interface MedicalRecordsApi {
  listDocuments(filters: DocumentFilters): Promise<DocumentListResponse>;
  getDocument(documentId: string): Promise<MedicalDocument>;
  uploadDocument(input: UploadDocumentInput): Promise<MedicalDocument>;
  retryDocument(documentId: string): Promise<MedicalDocument>;
  getDocumentExtractions(documentId: string): Promise<LabExtraction[]>;
  submitReview(submission: ReviewSubmission): Promise<LabExtraction>;
  getValidatedObservations(patientId: string): Promise<ValidatedObservationsResponse>;
  getTrend(patientId: string, canonicalTestKey: string): Promise<LabTrendResponse>;
  /** `language` defaults to 'en'. A patient gets 403 CONTENT_NOT_APPROVED until a doctor approves. */
  getExplanation(patientId: string, documentId: string, language?: ExplanationGenerationRequest['language']): Promise<Explanation | null>;
  generateExplanation(request: ExplanationGenerationRequest): Promise<Explanation>;
  decideExplanation(request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse>;
}
