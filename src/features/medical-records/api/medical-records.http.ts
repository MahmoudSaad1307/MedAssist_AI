import { ApiError } from '@/core/api/api-error';
import type { MedicalRecordsApi } from './medical-records.api';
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

/**
 * Intentionally unreachable until Mahmoud approves C1–C12 and assigns endpoint IDs/paths.
 * Do not add guessed gateway URLs here.
 */
export class MedicalRecordsHttpApi implements MedicalRecordsApi {
  private unavailable<T>(): Promise<T> {
    return Promise.reject(
      new ApiError(503, 'AI_UNAVAILABLE', 'Live medical-records integration is not configured.')
    );
  }

  listDocuments(_filters: DocumentFilters): Promise<DocumentListResponse> {
    void _filters;
    return this.unavailable();
  }
  getDocument(_documentId: string): Promise<MedicalDocument> {
    void _documentId;
    return this.unavailable();
  }
  uploadDocument(_input: UploadDocumentInput): Promise<MedicalDocument> {
    void _input;
    return this.unavailable();
  }
  retryDocument(_documentId: string): Promise<MedicalDocument> {
    void _documentId;
    return this.unavailable();
  }
  getDocumentExtractions(_documentId: string): Promise<LabExtraction[]> {
    void _documentId;
    return this.unavailable();
  }
  submitReview(_submission: ReviewSubmission): Promise<LabExtraction> {
    void _submission;
    return this.unavailable();
  }
  getValidatedObservations(_patientId: string): Promise<ValidatedObservationsResponse> {
    void _patientId;
    return this.unavailable();
  }
  getTrend(_patientId: string, _canonicalTestKey: string): Promise<LabTrendResponse> {
    void _patientId;
    void _canonicalTestKey;
    return this.unavailable();
  }
  getExplanation(_patientId: string, _documentId: string): Promise<Explanation | null> {
    void _patientId;
    void _documentId;
    return this.unavailable();
  }
  generateExplanation(_request: ExplanationGenerationRequest): Promise<Explanation> {
    void _request;
    return this.unavailable();
  }
  decideExplanation(_request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse> {
    void _request;
    return this.unavailable();
  }
}

export const medicalRecordsHttpApi = new MedicalRecordsHttpApi();
