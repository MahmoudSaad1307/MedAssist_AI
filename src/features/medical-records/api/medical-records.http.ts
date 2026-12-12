import { apiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';
import type { MedicalRecordsApi } from './medical-records.api';
import {
  categoryToGateway,
  failClosed,
  mapGatewayDocument,
  mapGatewayDocumentList,
  mapGatewayExtraction,
  mapGatewayExtractionList,
  mapGatewayExplanation,
  mapGatewayExplanationDecision,
  mapGatewayObservations,
  mapGatewayTrend,
  statusToGateway,
  uploadDocumentWithProgress,
} from './medical-records.gateway';
import {
  ExplanationDecisionRequestSchema,
  ExplanationGenerationRequestSchema,
} from '../models/medical-records.schemas';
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
 * Live gateway adapter.
 *
 *  - F1 upload, F2 list, F3 get, F4 analyze/retry, F8 extractions and F5 review are wired to
 *    gateway/routes/documents.py. Network failures are converted to 503 (failClosed) so the runner
 *    never shows mock lab data for a real document.
 *  - F7 trends and F9 validated observations read only doctor-verified values from the gateway.
 *  - Explanations (F6): generate, get and decide are wired to gateway/routes/lab_explanations.py. The paths
 *    for get and decide are PROPOSED (not yet in api-contract.md). Drafts exist only for doctor-verified
 *    values and retrieved sources; a patient gets 403 CONTENT_NOT_APPROVED until a doctor approves.
 *    Do not add guessed gateway URLs here.
 *  - F4, F5, F6, F7, F8 and F9 must be switched to `real` together with F1-F3: a real document with mock
 *    extractions, trends or explanations would be misleading.
 */
export class MedicalRecordsHttpApi implements MedicalRecordsApi {
  // F5 needs the document id, which ReviewSubmission does not carry. It is learned when the
  // extractions are loaded (the review screen always loads them first).
  private readonly resultDocuments = new Map<string, string>();

  async listDocuments(filters: DocumentFilters): Promise<DocumentListResponse> {
    const body = await failClosed(
      apiClient.get<unknown>('/api/documents', {
        params: {
          patient_id: filters.patient_id,
          category: filters.category ? categoryToGateway(filters.category) : undefined,
          status: filters.status ? statusToGateway(filters.status) : undefined,
        },
      })
    );
    return mapGatewayDocumentList(body, filters);
  }

  async getDocument(documentId: string): Promise<MedicalDocument> {
    const body = await failClosed(
      apiClient.get<unknown>(`/api/documents/${encodeURIComponent(documentId)}`)
    );
    return mapGatewayDocument(body);
  }

  async uploadDocument(input: UploadDocumentInput): Promise<MedicalDocument> {
    const body = await failClosed(uploadDocumentWithProgress(input));
    return mapGatewayDocument(body);
  }

  async retryDocument(documentId: string): Promise<MedicalDocument> {
    const body = await failClosed(
      apiClient.post<unknown>(`/api/documents/${encodeURIComponent(documentId)}/analyze`)
    );
    return mapGatewayDocument(body);
  }

  async getDocumentExtractions(documentId: string): Promise<LabExtraction[]> {
    const body = await failClosed(
      apiClient.get<unknown>(`/api/documents/${encodeURIComponent(documentId)}/extractions`)
    );
    const items = mapGatewayExtractionList(body);
    items.forEach((item) => this.resultDocuments.set(item.result_id, item.document_id));
    return items;
  }

  async submitReview(submission: ReviewSubmission): Promise<LabExtraction> {
    const documentId = this.resultDocuments.get(submission.result_id);
    if (!documentId) {
      throw new ApiError(409, 'INVALID_INPUT', 'Reload the document before reviewing this result.');
    }
    const body = await failClosed(
      apiClient.post<unknown>(`/api/labs/${encodeURIComponent(documentId)}/review`, submission)
    );
    const extraction = mapGatewayExtraction(body);
    this.resultDocuments.set(extraction.result_id, extraction.document_id);
    return extraction;
  }
  async getValidatedObservations(patientId: string): Promise<ValidatedObservationsResponse> {
    const body = await failClosed(
      apiClient.get<unknown>(`/api/patients/${encodeURIComponent(patientId)}/lab-observations`)
    );
    return mapGatewayObservations(body);
  }

  async getTrend(patientId: string, canonicalTestKey: string): Promise<LabTrendResponse> {
    const body = await failClosed(
      apiClient.get<unknown>(`/api/patients/${encodeURIComponent(patientId)}/lab-trends`, {
        params: { test: canonicalTestKey },
      })
    );
    return mapGatewayTrend(body, canonicalTestKey);
  }
  async getExplanation(
    patientId: string,
    documentId: string,
    language: ExplanationGenerationRequest['language'] = 'en'
  ): Promise<Explanation | null> {
    const body = await failClosed(
      apiClient.get<unknown>(`/api/labs/${encodeURIComponent(documentId)}/explanation`, {
        params: { patient_id: patientId, language },
      })
    );
    return mapGatewayExplanation(body);
  }

  async generateExplanation(request: ExplanationGenerationRequest): Promise<Explanation> {
    const valid = ExplanationGenerationRequestSchema.safeParse(request);
    if (!valid.success) {
      throw new ApiError(400, 'INVALID_INPUT', 'The supplied medical-records request is invalid.');
    }
    const body = await failClosed(
      apiClient.post<unknown>(
        `/api/labs/${encodeURIComponent(valid.data.document_id)}/explain`,
        { patient_id: valid.data.patient_id, language: valid.data.language },
        // Generation runs a local model; the default 15 s client timeout is too short.
        { timeoutMs: 120_000 }
      )
    );
    const explanation = mapGatewayExplanation(body);
    if (explanation === null) {
      throw new ApiError(502, 'AI_INVALID_OUTPUT', 'The server returned an unexpected explanation.');
    }
    return explanation;
  }

  async decideExplanation(request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse> {
    const valid = ExplanationDecisionRequestSchema.safeParse(request);
    if (!valid.success) {
      throw new ApiError(400, 'INVALID_INPUT', 'The supplied medical-records request is invalid.');
    }
    const body = await failClosed(
      apiClient.post<unknown>(`/api/lab-explanations/${encodeURIComponent(valid.data.explanation_id)}/decision`, {
        decision: valid.data.decision,
        reason: valid.data.reason,
        ...(valid.data.edited_text === undefined ? {} : { edited_text: valid.data.edited_text }),
      })
    );
    return mapGatewayExplanationDecision(body);
  }
}

export const medicalRecordsHttpApi = new MedicalRecordsHttpApi();
