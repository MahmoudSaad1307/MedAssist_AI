import { executeApiCall } from '@/core/api/mock-runner';
import type { MedicalRecordsApi } from './medical-records.api';
import { medicalRecordsHttpApi } from './medical-records.http';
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

class MedicalRecordsService implements MedicalRecordsApi {
  // Empty ID deliberately has no registry entry: executeApiCall defaults it to mock.
  // This keeps the feature inside the shared latency/forced-error runner without inventing an endpoint ID.
  private run<T>(mock: (api: MedicalRecordsApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    return executeApiCall('', async () => {
      const { medicalRecordsMockApi } = await import('./medical-records.mock');
      return mock(medicalRecordsMockApi);
    }, http);
  }

  listDocuments(filters: DocumentFilters): Promise<DocumentListResponse> {
    return this.run((api) => api.listDocuments(filters), () => medicalRecordsHttpApi.listDocuments(filters));
  }
  getDocument(documentId: string): Promise<MedicalDocument> {
    return this.run((api) => api.getDocument(documentId), () => medicalRecordsHttpApi.getDocument(documentId));
  }
  uploadDocument(input: UploadDocumentInput): Promise<MedicalDocument> {
    return this.run((api) => api.uploadDocument(input), () => medicalRecordsHttpApi.uploadDocument(input));
  }
  retryDocument(documentId: string): Promise<MedicalDocument> {
    return this.run((api) => api.retryDocument(documentId), () => medicalRecordsHttpApi.retryDocument(documentId));
  }
  getDocumentExtractions(documentId: string): Promise<LabExtraction[]> {
    return this.run((api) => api.getDocumentExtractions(documentId), () => medicalRecordsHttpApi.getDocumentExtractions(documentId));
  }
  submitReview(submission: ReviewSubmission): Promise<LabExtraction> {
    return this.run((api) => api.submitReview(submission), () => medicalRecordsHttpApi.submitReview(submission));
  }
  getValidatedObservations(patientId: string): Promise<ValidatedObservationsResponse> {
    return this.run((api) => api.getValidatedObservations(patientId), () => medicalRecordsHttpApi.getValidatedObservations(patientId));
  }
  getTrend(patientId: string, canonicalTestKey: string): Promise<LabTrendResponse> {
    return this.run((api) => api.getTrend(patientId, canonicalTestKey), () => medicalRecordsHttpApi.getTrend(patientId, canonicalTestKey));
  }
  getExplanation(patientId: string, documentId: string): Promise<Explanation | null> {
    return this.run((api) => api.getExplanation(patientId, documentId), () => medicalRecordsHttpApi.getExplanation(patientId, documentId));
  }
  generateExplanation(request: ExplanationGenerationRequest): Promise<Explanation> {
    return this.run((api) => api.generateExplanation(request), () => medicalRecordsHttpApi.generateExplanation(request));
  }
  decideExplanation(request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse> {
    return this.run((api) => api.decideExplanation(request), () => medicalRecordsHttpApi.decideExplanation(request));
  }
}

export const medicalRecordsApi = new MedicalRecordsService();
