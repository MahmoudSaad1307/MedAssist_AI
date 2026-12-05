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
  // F1-F9 are wired to real HTTP (see medical-records.http.ts). All three explanation calls (generate, get,
  // decide) share the existing F6 registry entry on purpose: no new endpoint IDs are invented, and a real
  // document must never be shown with a mock explanation. Switch F1-F9 to real together.
  // An empty ID has no registry entry: executeApiCall defaults it to mock.
  private run<T>(endpointId: string, mock: (api: MedicalRecordsApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    return executeApiCall(endpointId, async () => {
      const { medicalRecordsMockApi } = await import('./medical-records.mock');
      return mock(medicalRecordsMockApi);
    }, http);
  }

  listDocuments(filters: DocumentFilters): Promise<DocumentListResponse> {
    return this.run('F2', (api) => api.listDocuments(filters), () => medicalRecordsHttpApi.listDocuments(filters));
  }
  getDocument(documentId: string): Promise<MedicalDocument> {
    return this.run('F3', (api) => api.getDocument(documentId), () => medicalRecordsHttpApi.getDocument(documentId));
  }
  uploadDocument(input: UploadDocumentInput): Promise<MedicalDocument> {
    return this.run('F1', (api) => api.uploadDocument(input), () => medicalRecordsHttpApi.uploadDocument(input));
  }
  retryDocument(documentId: string): Promise<MedicalDocument> {
    return this.run('F4', (api) => api.retryDocument(documentId), () => medicalRecordsHttpApi.retryDocument(documentId));
  }
  getDocumentExtractions(documentId: string): Promise<LabExtraction[]> {
    return this.run('F8', (api) => api.getDocumentExtractions(documentId), () => medicalRecordsHttpApi.getDocumentExtractions(documentId));
  }
  submitReview(submission: ReviewSubmission): Promise<LabExtraction> {
    return this.run('F5', (api) => api.submitReview(submission), () => medicalRecordsHttpApi.submitReview(submission));
  }
  getValidatedObservations(patientId: string): Promise<ValidatedObservationsResponse> {
    return this.run('F9', (api) => api.getValidatedObservations(patientId), () => medicalRecordsHttpApi.getValidatedObservations(patientId));
  }
  getTrend(patientId: string, canonicalTestKey: string): Promise<LabTrendResponse> {
    return this.run('F7', (api) => api.getTrend(patientId, canonicalTestKey), () => medicalRecordsHttpApi.getTrend(patientId, canonicalTestKey));
  }
  getExplanation(patientId: string, documentId: string, language?: ExplanationGenerationRequest['language']): Promise<Explanation | null> {
    return this.run('F6', (api) => api.getExplanation(patientId, documentId, language), () => medicalRecordsHttpApi.getExplanation(patientId, documentId, language));
  }
  generateExplanation(request: ExplanationGenerationRequest): Promise<Explanation> {
    return this.run('F6', (api) => api.generateExplanation(request), () => medicalRecordsHttpApi.generateExplanation(request));
  }
  decideExplanation(request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse> {
    return this.run('F6', (api) => api.decideExplanation(request), () => medicalRecordsHttpApi.decideExplanation(request));
  }
}

export const medicalRecordsApi = new MedicalRecordsService();
