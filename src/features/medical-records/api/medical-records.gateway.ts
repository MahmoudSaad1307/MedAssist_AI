import { ApiError } from '@/core/api/api-error';
import { apiClient, getActiveSandboxHeaders, getCsrfTokenFromCookie } from '@/core/api/api-client';
import { env } from '@/core/config/env';
import {
  CategorySuggestionSchema,
  ExplanationDecisionResponseSchema,
  ExplanationResponseSchema,
  LabExtractionListResponseSchema,
  LabExtractionSchema,
  LabTrendResponseSchema,
  MedicalDocumentSchema,
  ValidatedObservationsResponseSchema,
} from '../models/medical-records.schemas';
import type {
  DocumentFilters,
  DocumentListResponse,
  Explanation,
  ExplanationDecisionResponse,
  LabExtraction,
  LabTrendResponse,
  MedicalDocument,
  ValidatedObservationsResponse,
  MedicalDocumentCategory,
  MedicalDocumentStatus,
  UploadDocumentInput,
} from '../models/medical-records';

/**
 * Adapter between the real gateway documents API (F1-F3, gateway/routes/documents.py)
 * and the frozen wire model used by the UI.
 *
 * Differences handled here:
 *  - The gateway uses hyphenated values ("clinical-history", "needs-review").
 *  - The gateway list is `{ documents: [...] }` with no paging; paging happens here.
 *  - The gateway record includes storage fields (object_path, storage_url, file_url).
 *    They are NEVER passed to the UI: the storage bucket is public, so the original file
 *    must be opened through the authenticated /api/files/{document_id} route instead.
 */

const DEFAULT_PAGE_SIZE = 20;
const UPLOAD_TIMEOUT_MS = 120_000;

const CATEGORY_FROM_GATEWAY: Record<string, MedicalDocumentCategory> = {
  laboratory: 'laboratory',
  imaging: 'imaging',
  medication: 'medication',
  'clinical-history': 'clinical_history',
};

const STATUS_FROM_GATEWAY: Record<string, MedicalDocumentStatus> = {
  uploaded: 'uploaded',
  processing: 'processing',
  'needs-review': 'needs_review',
  validated: 'validated',
  failed: 'failed',
};

export function categoryToGateway(category: MedicalDocumentCategory): string {
  return category === 'clinical_history' ? 'clinical-history' : category;
}

export function statusToGateway(status: MedicalDocumentStatus): string {
  return status === 'needs_review' ? 'needs-review' : status;
}

function withOffset(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return /(?:Z|[+-]\d{2}:?\d{2})$/i.test(value) ? value : `${value}Z`;
}

/**
 * The gateway stores the suggestion in three flat fields. A missing or unusable suggestion becomes `null`:
 * it is optional information and must never make a whole document unreadable.
 */
function mapSuggestion(raw: Record<string, unknown>): unknown {
  const { suggested_category, suggestion_source, suggestion_confidence } = raw;
  const category = typeof suggested_category === 'string' ? CATEGORY_FROM_GATEWAY[suggested_category] : undefined;
  if (!category) return null;
  const parsed = CategorySuggestionSchema.safeParse({
    category,
    source: suggestion_source,
    confidence: suggestion_confidence,
  });
  return parsed.success ? parsed.data : null;
}

/** Maps one gateway record to the UI model. Throws a non-PHI ApiError if the record is not usable. */
export function mapGatewayDocument(record: unknown): MedicalDocument {
  const raw = (typeof record === 'object' && record !== null ? record : {}) as Record<string, unknown>;
  const { document_id, patient_id, file_name, file_size_bytes, category, status, uploaded_at, page_count, error_message } = raw;
  const suggestion = mapSuggestion(raw);
  const parsed = MedicalDocumentSchema.safeParse({
    document_id,
    patient_id,
    file_name,
    size_bytes: typeof file_size_bytes === 'string' ? Number(file_size_bytes) : file_size_bytes,
    category: typeof category === 'string' ? CATEGORY_FROM_GATEWAY[category] : undefined,
    status: typeof status === 'string' ? STATUS_FROM_GATEWAY[status] : undefined,
    uploaded_at: withOffset(uploaded_at),
    // Filled by the gateway pipeline. error_message is a fixed, non-PHI sentence chosen server-side.
    page_count: page_count ?? null,
    error_message: error_message ?? null,
    // Only present when the classifier made a suggestion, so documents without one are unchanged.
    ...(suggestion ? { suggestion } : {}),
  });
  if (!parsed.success) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned an unexpected document record.');
  }
  return parsed.data;
}

/** F5 / F8: one extraction in the exact wire shape. A mismatch is a non-PHI 502, never a partial value. */
export function mapGatewayExtraction(record: unknown): LabExtraction {
  const parsed = LabExtractionSchema.safeParse(record);
  if (!parsed.success) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned an unexpected lab result.');
  }
  return parsed.data;
}

/** F8: `{ items, total }` of extractions. */
export function mapGatewayExtractionList(body: unknown): LabExtraction[] {
  const parsed = LabExtractionListResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned an unexpected lab result list.');
  }
  return parsed.data.items;
}

/** F9: doctor-validated observations only. Anything else from the server is rejected, not displayed. */
export function mapGatewayObservations(body: unknown): ValidatedObservationsResponse {
  const parsed = ValidatedObservationsResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned unexpected validated observations.');
  }
  return parsed.data;
}

/** F7: one test's validated series. */
export function mapGatewayTrend(body: unknown, expectedTestKey: string): LabTrendResponse {
  const parsed = LabTrendResponseSchema.safeParse(body);
  if (!parsed.success || parsed.data.canonical_test_key !== expectedTestKey) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned an unexpected lab trend.');
  }
  return parsed.data;
}

/**
 * F6: one explanation (or `null` when none exists yet). Strict: a draft with an unknown field, or with no
 * traceable sources, is refused rather than shown. The error never contains any of the explanation text.
 */
export function mapGatewayExplanation(body: unknown): Explanation | null {
  const parsed = ExplanationResponseSchema.safeParse(body);
  if (!parsed.success || (parsed.data !== null && parsed.data.sources.length === 0)) {
    throw new ApiError(502, 'AI_INVALID_OUTPUT', 'The server returned an unexpected explanation.');
  }
  return parsed.data;
}

/** F6: `{ explanation }` returned after a doctor decision. */
export function mapGatewayExplanationDecision(body: unknown): ExplanationDecisionResponse {
  const parsed = ExplanationDecisionResponseSchema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(502, 'AI_INVALID_OUTPUT', 'The server returned an unexpected explanation decision.');
  }
  return parsed.data;
}

/** Maps the gateway list (`{ documents }`) to `{ items, total }`, newest first, with client-side paging. */
export function mapGatewayDocumentList(body: unknown, filters: DocumentFilters): DocumentListResponse {
  const documents =
    typeof body === 'object' && body !== null && Array.isArray((body as { documents?: unknown }).documents)
      ? (body as { documents: unknown[] }).documents
      : null;
  if (!documents) {
    throw new ApiError(502, 'INTERNAL_ERROR', 'The server returned an unexpected document list.');
  }
  const all = documents
    .map(mapGatewayDocument)
    .sort((left, right) => Date.parse(right.uploaded_at) - Date.parse(left.uploaded_at));
  const pageSize = filters.page_size ?? DEFAULT_PAGE_SIZE;
  const page = filters.page ?? 1;
  const start = (page - 1) * pageSize;
  return { items: all.slice(start, start + pageSize), total: all.length };
}

/**
 * ApiError.networkError() has status 0, and executeApiCall() silently falls back to MOCK data on
 * status 0. For medical documents that would show fake records (or a fake successful upload) when
 * the gateway is down, so network failures are converted to an explicit 503 instead.
 */
export async function failClosed<T>(call: Promise<T>): Promise<T> {
  try {
    return await call;
  } catch (error) {
    if (error instanceof ApiError && error.status === 0) {
      throw new ApiError(503, 'INTERNAL_ERROR', 'The medical records service is unreachable.');
    }
    throw error;
  }
}

export function gatewayUrl(path: string): string {
  return `${env.apiBaseUrl.replace(/\/+$/, '')}${path.startsWith('/') ? path : `/${path}`}`;
}

export function gatewayHeaders(): Headers {
  const headers = new Headers();
  const csrf = getCsrfTokenFromCookie();
  if (csrf) headers.set('X-CSRF-Token', csrf);
  const sandboxHeaders = getActiveSandboxHeaders();
  for (const [key, val] of Object.entries(sandboxHeaders)) {
    if (val) headers.set(key, val);
  }
  return headers;
}

interface InitUploadResponse {
  document_id: string;
  object_path: string;
  storage_backend?: 'supabase' | 'local';
  upload_url: string;
  method?: string;
  headers?: Record<string, string>;
}

const MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
};

function inferMimeType(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  const match = Object.entries(MIME_BY_EXT).find(([ext]) => lower.endsWith(ext));
  return match ? match[1] : 'application/octet-stream';
}

function putFileWithProgress(
  url: string,
  file: File,
  extraHeaders: Record<string, string>,
  useGatewayAuth: boolean,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Upload cancelled', 'AbortError'));
      return;
    }

    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    xhr.withCredentials = useGatewayAuth;

    if (useGatewayAuth) {
      gatewayHeaders().forEach((value, key) => xhr.setRequestHeader(key, value));
    }
    for (const [key, value] of Object.entries(extraHeaders)) {
      if (value) xhr.setRequestHeader(key, value);
    }
    xhr.timeout = UPLOAD_TIMEOUT_MS;

    const onAbort = () => xhr.abort();
    signal?.addEventListener('abort', onAbort, { once: true });
    const cleanup = () => signal?.removeEventListener('abort', onAbort);

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) {
        onProgress?.(5 + (event.loaded / event.total) * 85);
      }
    };
    xhr.onload = () => {
      cleanup();
      if (xhr.status >= 200 && xhr.status < 300) {
        resolve();
        return;
      }
      let errorBody: { error?: string; code?: string; details?: string[] } = {
        error: xhr.statusText || 'Direct upload failed',
        code: 'INTERNAL_ERROR',
      };
      try {
        const parsed = JSON.parse(xhr.responseText);
        if (typeof parsed === 'object' && parsed !== null) {
          errorBody = parsed;
        }
      } catch {
        // non-JSON storage response
      }
      reject(ApiError.fromJson(errorBody, xhr.status));
    };
    xhr.onerror = () => {
      cleanup();
      reject(ApiError.networkError('Network request failed'));
    };
    xhr.ontimeout = () => {
      cleanup();
      reject(ApiError.timeout('Upload timed out'));
    };
    xhr.onabort = () => {
      cleanup();
      reject(new DOMException('Upload cancelled', 'AbortError'));
    };
    xhr.send(file);
  });
}

/**
 * F1: direct signed upload (/api/uploads/init -> direct PUT to object storage -> /api/uploads/complete).
 * Bypasses serverless proxy body limits while keeping progress events and AbortSignal cancellation.
 */
export async function uploadDocumentWithProgress(input: UploadDocumentInput): Promise<unknown> {
  if (input.signal?.aborted) {
    throw new DOMException('Upload cancelled', 'AbortError');
  }

  const contentType = inferMimeType(input.file);
  input.on_progress?.(2);

  const init = await apiClient.post<InitUploadResponse>(
    '/api/uploads/init',
    {
      patient_id: input.patient_id,
      file_name: input.file.name,
      content_type: contentType,
      file_size_bytes: input.file.size,
      category: categoryToGateway(input.category ?? 'laboratory'),
    },
    { signal: input.signal, timeoutMs: UPLOAD_TIMEOUT_MS }
  );

  const isLocalBackend = (init.storage_backend ?? 'local') !== 'supabase';
  const targetUrl = isLocalBackend
    ? gatewayUrl(`/api/uploads/direct/${init.object_path}`)
    : init.upload_url;

  await putFileWithProgress(
    targetUrl,
    input.file,
    init.headers ?? { 'Content-Type': contentType },
    isLocalBackend,
    input.on_progress,
    input.signal
  );

  const completed = await apiClient.post<unknown>(
    '/api/uploads/complete',
    { document_id: init.document_id },
    { signal: input.signal, timeoutMs: UPLOAD_TIMEOUT_MS }
  );
  input.on_progress?.(100);
  return completed;
}
