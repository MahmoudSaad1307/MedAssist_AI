import { ApiError } from '@/core/api/api-error';
import type { ZodType } from 'zod';
import {
  ExplanationDecisionResponseSchema,
  ExplanationResponseSchema,
  ExplanationSchema,
  LabExtractionListResponseSchema,
  LabExtractionSchema,
  LabTrendResponseSchema,
  MedicalDocumentSchema,
  DocumentListResponseSchema,
  ValidatedObservationsResponseSchema,
  ReviewSubmissionSchema,
  DocumentFiltersSchema,
  ExplanationGenerationRequestSchema,
  ExplanationDecisionRequestSchema,
} from '../models/medical-records.schemas';
import { applyEdit, canVerify, canChartAsOneSeries, selectValidatedObservations } from '../models/lab-logic';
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
import { INITIAL_LAB_EXTRACTIONS, INITIAL_MEDICAL_DOCUMENTS } from '../mocks/medical-records.data';
import type { MedicalRecordsApi } from './medical-records.api';

const clone = <T>(value: T): T => structuredClone(value);
const now = (): string => new Date().toISOString();
const DEMO_REVIEWER_ID = 'doctor_demo_001';


function parseRequest<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(400, 'INVALID_INPUT', 'The supplied medical-records request is invalid.');
  }
  return result.data;
}

function parseResponse<T>(schema: ZodType<T>, value: unknown): T {
  const result = schema.safeParse(value);
  if (!result.success) {
    throw new ApiError(502, 'AI_INVALID_OUTPUT', 'The medical-records service returned an invalid response.');
  }
  return result.data;
}

export class MedicalRecordsMockApi implements MedicalRecordsApi {
  private documents: MedicalDocument[] = clone(INITIAL_MEDICAL_DOCUMENTS);
  private extractions: LabExtraction[] = clone(INITIAL_LAB_EXTRACTIONS);
  private explanations: Explanation[] = [];
  private nextDocumentNumber = 100;
  private readonly processingTimers = new Set<ReturnType<typeof setTimeout>>();

  private scheduleProcessing(documentId: string): void {
    const schedule = (delay: number, expectedStatus: MedicalDocument['status'], status: MedicalDocument['status']): void => {
      const timer = setTimeout(() => {
        this.processingTimers.delete(timer);
        const document = this.documents.find((item) => item.document_id === documentId);
        if (document?.status === expectedStatus) document.status = status;
      }, delay);
      this.processingTimers.add(timer);
    };
    schedule(100, 'uploaded', 'processing');
    schedule(600, 'processing', 'needs_review');
  }

  async listDocuments(filters: DocumentFilters): Promise<DocumentListResponse> {
    filters = parseRequest(DocumentFiltersSchema, filters);
    let items = this.documents.filter((document) => {
      if (filters.patient_id && document.patient_id !== filters.patient_id) return false;
      if (filters.category && document.category !== filters.category) return false;
      if (filters.status && document.status !== filters.status) return false;
      return true;
    });
    items = [...items].sort((left, right) => right.uploaded_at.localeCompare(left.uploaded_at));
    const total = items.length;
    const page = Math.max(1, filters.page ?? 1);
    const pageSize = Math.max(1, filters.page_size ?? 20);
    const start = (page - 1) * pageSize;
    const response = { items: clone(items.slice(start, start + pageSize)), total };
    return parseResponse(DocumentListResponseSchema, response);
  }

  async getDocument(documentId: string): Promise<MedicalDocument> {
    const document = this.documents.find((item) => item.document_id === documentId);
    if (!document) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'The requested document was not found.');
    return parseResponse(MedicalDocumentSchema, clone(document));
  }

  async uploadDocument(input: UploadDocumentInput): Promise<MedicalDocument> {
    const { file, signal, on_progress: onProgress } = input;
    if (!input.patient_id.trim()) {
      throw new ApiError(400, 'INVALID_INPUT', 'A patient reference is required.');
    }
    if (!file.name.trim() || file.size <= 0) {
      throw new ApiError(400, 'INVALID_INPUT', 'Choose a non-empty document file.');
    }
    const extension = file.name.split('.').pop()?.toLowerCase();
    const accepted = new Set(['pdf', 'png', 'jpg', 'jpeg']);
    if (!extension || !accepted.has(extension)) {
      throw new ApiError(400, 'UNSUPPORTED_FILE_TYPE', 'Only PDF, PNG, and JPG files are supported.');
    }
    const mimeByExtension: Record<string, string[]> = {
      pdf: ['application/pdf'],
      png: ['image/png'],
      jpg: ['image/jpeg'],
      jpeg: ['image/jpeg'],
    };
    if (!mimeByExtension[extension]?.includes(file.type)) {
      throw new ApiError(400, 'UNSUPPORTED_FILE_TYPE', 'The file extension and media type do not match.');
    }

    const reportProgress = async (progress: number): Promise<void> => {
      if (signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');
      onProgress?.(progress);
      await new Promise<void>((resolve) => setTimeout(resolve, 12));
    };
    await reportProgress(10);
    await reportProgress(45);
    await reportProgress(80);
    await reportProgress(100);
    if (signal?.aborted) throw new DOMException('Upload cancelled.', 'AbortError');

    const document: MedicalDocument = {
      document_id: `mdoc_demo_${this.nextDocumentNumber++}`,
      patient_id: input.patient_id,
      file_name: file.name,
      size_bytes: file.size,
      category: input.category ?? 'laboratory',
      status: 'uploaded',
      uploaded_at: now(),
      page_count: null,
      error_message: null,
    };
    this.documents.unshift(document);
    this.scheduleProcessing(document.document_id);
    return parseResponse(MedicalDocumentSchema, clone(document));
  }

  async retryDocument(documentId: string): Promise<MedicalDocument> {
    const document = this.documents.find((item) => item.document_id === documentId);
    if (!document) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'The requested document was not found.');
    if (document.status !== 'failed') {
      throw new ApiError(409, 'ALREADY_REVIEWED', 'This document cannot be retried in its current state.');
    }
    document.status = 'uploaded';
    document.error_message = null;
    this.scheduleProcessing(document.document_id);
    return parseResponse(MedicalDocumentSchema, clone(document));
  }

  async getDocumentExtractions(documentId: string): Promise<LabExtraction[]> {
    const document = this.documents.find((item) => item.document_id === documentId);
    if (!document) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'The requested document was not found.');
    const items = this.extractions.filter((item) => item.document_id === documentId);
    return parseResponse(LabExtractionListResponseSchema, { items: clone(items), total: items.length }).items;
  }

  async submitReview(submission: ReviewSubmission): Promise<LabExtraction> {
    submission = parseRequest(ReviewSubmissionSchema, submission);
    const index = this.extractions.findIndex(
      (item) => item.result_id === submission.result_id && item.patient_id === submission.patient_id
    );
    if (index < 0) throw new ApiError(404, 'ENTITY_NOT_FOUND', 'The requested extraction was not found.');
    const current = this.extractions[index];
    if (!current) throw new ApiError(404, 'ENTITY_NOT_FOUND', 'The requested extraction was not found.');
    if (current.version !== submission.expected_version) {
      throw new ApiError(409, 'ALREADY_REVIEWED', 'This extraction changed. Refresh it before reviewing again.');
    }
    if (submission.decision !== 'correct' && submission.edit !== null) {
      throw new ApiError(400, 'INVALID_INPUT', 'Correction values are not valid for this review action.');
    }
    if (submission.decision !== 'flag' && submission.flag_reason !== null) {
      throw new ApiError(400, 'INVALID_INPUT', 'A flag reason is only valid when flagging a result.');
    }

    let next: LabExtraction;
    if (submission.decision === 'flag') {
      if (!submission.flag_reason?.trim()) {
        throw new ApiError(400, 'INVALID_INPUT', 'A reason is required when flagging an extraction.');
      }
      next = {
        ...current,
        review: {
          ...current.review,
          status: 'flagged',
          verified: null,
          flag_reason: submission.flag_reason.trim(),
          acknowledged_uncertain: false,
          reviewed_by: DEMO_REVIEWER_ID,
          reviewed_at: now(),
        },
        version: current.version + 1,
      };
    } else if (submission.decision === 'correct') {
      if (!submission.edit) throw new ApiError(400, 'INVALID_INPUT', 'Correction values are required.');
      next = applyEdit(current, submission.edit);
      next = {
        ...next,
        review: {
          ...next.review,
          reviewed_by: DEMO_REVIEWER_ID,
          reviewed_at: now(),
        },
      };
    } else {
      if (!canVerify(current, { acknowledgeUncertain: submission.acknowledge_uncertain })) {
        throw new ApiError(400, 'INVALID_INPUT', 'Acknowledge the extraction uncertainty before verifying.');
      }
      const values = current.review.status === 'corrected' ? current.review.verified : null;
      const verified = values ?? {
        value_number: current.extracted.value_number,
        unit: current.extracted.unit,
        low: current.reference_range.low,
        high: current.reference_range.high,
      };
      next = {
        ...current,
        review: {
          ...current.review,
          status: 'verified',
          verified: clone(verified),
          flag_reason: null,
          acknowledged_uncertain: submission.acknowledge_uncertain,
          reviewed_by: DEMO_REVIEWER_ID,
          reviewed_at: now(),
        },
        version: current.version + 1,
      };
    }

    this.extractions[index] = next;
    const document = this.documents.find((item) => item.document_id === next.document_id);
    if (document) {
      const documentResults = this.extractions.filter((item) => item.document_id === next.document_id);
      document.status = documentResults.length > 0 && documentResults.every((item) => item.review.status === 'verified')
        ? 'validated'
        : 'needs_review';
    }
    return parseResponse(LabExtractionSchema, clone(next));
  }

  async getValidatedObservations(patientId: string): Promise<ValidatedObservationsResponse> {
    const patientExtractions = this.extractions.filter((item) => item.patient_id === patientId);
    const items = selectValidatedObservations(patientExtractions);
    return parseResponse(ValidatedObservationsResponseSchema, { items, total: items.length });
  }

  async getTrend(patientId: string, canonicalTestKey: string): Promise<LabTrendResponse> {
    const observations = await this.getValidatedObservations(patientId);
    const items = observations.items.filter((item) => item.canonical_test_key === canonicalTestKey);
    if (items.length > 0 && !canChartAsOneSeries(items)) {
      return parseResponse(LabTrendResponseSchema, { canonical_test_key: canonicalTestKey, items: [], total: 0 });
    }
    const ordered = [...items].sort((left, right) => left.observed_on.localeCompare(right.observed_on));
    return parseResponse(LabTrendResponseSchema, {
      canonical_test_key: canonicalTestKey,
      items: ordered,
      total: ordered.length,
    });
  }

  async getExplanation(patientId: string, documentId: string): Promise<Explanation | null> {
    const explanation = this.explanations.find(
      (item) => item.patient_id === patientId && item.document_id === documentId
    ) ?? null;
    return parseResponse(ExplanationResponseSchema, clone(explanation));
  }

  async generateExplanation(request: ExplanationGenerationRequest): Promise<Explanation> {
    request = parseRequest(ExplanationGenerationRequestSchema, request);
    const document = this.documents.find(
      (item) => item.document_id === request.document_id && item.patient_id === request.patient_id
    );
    if (!document) throw new ApiError(404, 'DOCUMENT_NOT_FOUND', 'The requested document was not found.');
    const extractions = this.extractions.filter((item) => item.document_id === request.document_id);
    const observations = await this.getValidatedObservations(request.patient_id);
    const validatedForDocument = observations.items.filter((item) => item.document_id === request.document_id);
    if (validatedForDocument.length === 0 || extractions.length === 0) {
      throw new ApiError(422, 'NO_SOURCES_FOUND', 'No validated observations are available for an explanation.');
    }
    const explanation: Explanation = {
      explanation_id: `explanation_${request.document_id}`,
      patient_id: request.patient_id,
      document_id: request.document_id,
      language: request.language,
      text: request.language === 'ar'
        ? 'هذه مسودة توضيحية مبنية على القيم التي راجعها الطبيب والمصادر المرفقة.'
        : 'This is a draft summary of doctor-verified values and the attached reference source.',
      sources: [{
        document_id: 'knowledge_demo_001',
        title: 'Synthetic laboratory reference guide',
        organization: 'MedAssist Demonstration Library',
        year: 2025,
        page: 12,
        topic: 'laboratory reference interpretation',
        url: null,
      }],
      review_status: 'pending',
      reviewed_by: null,
      reviewed_at: null,
    };
    const existingIndex = this.explanations.findIndex((item) => item.explanation_id === explanation.explanation_id);
    if (existingIndex >= 0) this.explanations[existingIndex] = explanation;
    else this.explanations.unshift(explanation);
    return parseResponse(ExplanationSchema, clone(explanation));
  }

  async decideExplanation(request: ExplanationDecisionRequest): Promise<ExplanationDecisionResponse> {
    request = parseRequest(ExplanationDecisionRequestSchema, request);
    const explanation = this.explanations.find((item) => item.explanation_id === request.explanation_id);
    if (!explanation) throw new ApiError(404, 'ENTITY_NOT_FOUND', 'The requested explanation was not found.');
    if (explanation.review_status !== 'pending') {
      throw new ApiError(409, 'ALREADY_REVIEWED', 'This explanation has already been reviewed.');
    }
    if (request.decision === 'reject' && !request.reason?.trim()) {
      throw new ApiError(400, 'INVALID_INPUT', 'A reason is required when rejecting an explanation.');
    }
    if (request.edited_text !== undefined) explanation.text = request.edited_text;
    explanation.review_status = request.decision === 'reject' ? 'rejected' : 'approved';
    explanation.reviewed_by = DEMO_REVIEWER_ID;
    explanation.reviewed_at = now();
    return parseResponse(ExplanationDecisionResponseSchema, { explanation: clone(explanation) });
  }

  reset(): void {
    for (const timer of this.processingTimers) clearTimeout(timer);
    this.processingTimers.clear();
    this.documents = clone(INITIAL_MEDICAL_DOCUMENTS);
    this.extractions = clone(INITIAL_LAB_EXTRACTIONS);
    this.explanations = [];
    this.nextDocumentNumber = 100;
  }
}

export const medicalRecordsMockApi = new MedicalRecordsMockApi();
export const resetMedicalRecordsMock = (): void => medicalRecordsMockApi.reset();
