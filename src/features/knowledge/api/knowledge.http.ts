import type { KnowledgeApi } from './knowledge.api';
import type {
  KnowledgeSearchRequest,
  KnowledgeSearchResponse,
  CreateDocumentRequest,
  CreateDocumentResponse,
  UpdateDocumentRequest,
  ListDocumentsRequest,
  ListDocumentsResponse,
  KnowledgeDocument,
  DeleteDocumentResponse,
  ReingestDocumentResponse,
  UploadKnowledgeFileResponse,
  KnowledgeAnswerResponse,
} from '../models/knowledge';
import { apiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';

interface InitKnowledgeUploadResponse {
  storage_backend?: 'supabase' | 'local';
  object_path: string;
  upload_url: string;
  method?: string;
  headers?: Record<string, string>;
  file_url: string;
  original_filename?: string;
}

const KNOWLEDGE_MIME_BY_EXT: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

const DIRECT_UPLOAD_TIMEOUT_MS = 120_000;

function inferKnowledgeMimeType(file: File): string {
  if (file.type && file.type !== 'application/octet-stream') {
    return file.type;
  }
  const lower = file.name.toLowerCase();
  const match = Object.entries(KNOWLEDGE_MIME_BY_EXT).find(([ext]) => lower.endsWith(ext));
  return match ? match[1] : 'application/octet-stream';
}

async function putDirectToSignedUrl(init: InitKnowledgeUploadResponse, file: File): Promise<void> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), DIRECT_UPLOAD_TIMEOUT_MS);

  try {
    const res = await fetch(init.upload_url, {
      method: init.method || 'PUT',
      headers: init.headers,
      body: file,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    if (res.ok) {
      return;
    }

    const rawText = await res.text().catch(() => '');
    let detail = '';
    try {
      const parsed = JSON.parse(rawText) as { message?: string; error?: string };
      detail = parsed?.message || parsed?.error || '';
    } catch {
      const trimmed = rawText.trim();
      if (trimmed && !trimmed.startsWith('<')) {
        detail = trimmed.slice(0, 180);
      }
    }

    throw new ApiError(
      res.status,
      'STORAGE_UPLOAD_FAILED',
      detail
        ? `Direct storage upload failed (${res.status}: ${detail})`
        : `Direct storage upload failed (HTTP ${res.status})`
    );
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    if (err instanceof ApiError) {
      throw err;
    }
    if (err instanceof Error && err.name === 'AbortError') {
      throw ApiError.timeout(`Direct upload timed out after ${DIRECT_UPLOAD_TIMEOUT_MS}ms`);
    }
    const message = err instanceof Error ? err.message : 'Direct storage upload failed';
    throw ApiError.networkError(message);
  }
}

export class KnowledgeHttpApi implements KnowledgeApi {
  async searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    return apiClient.post<KnowledgeSearchResponse>('/api/knowledge/search', req, { timeoutMs: 30000 });
  }

  async answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse> {
    return apiClient.post<KnowledgeAnswerResponse>('/api/knowledge/answer', req, { timeoutMs: 60000 });
  }

  async uploadFile(file: File): Promise<UploadKnowledgeFileResponse> {
    const contentType = inferKnowledgeMimeType(file);
    const init = await apiClient.post<InitKnowledgeUploadResponse>('/api/knowledge/uploads/init', {
      file_name: file.name,
      content_type: contentType,
      file_size_bytes: file.size,
    });

    if (init.storage_backend === 'supabase') {
      await putDirectToSignedUrl(init, file);
      return {
        file_url: init.file_url,
        original_filename: init.original_filename || file.name,
        size_bytes: file.size,
      };
    }

    const formData = new FormData();
    formData.append('file', file);
    return apiClient.post<UploadKnowledgeFileResponse>('/api/files/upload', formData, { timeoutMs: 60000 });
  }

  async createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    return apiClient.post<CreateDocumentResponse>('/api/knowledge/documents', req);
  }

  async listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse> {
    const params = new URLSearchParams();
    if (req.status) params.set('status', req.status);
    if (req.topic) params.set('topic', req.topic);
    if (req.limit) params.set('limit', String(req.limit));

    return apiClient.get<ListDocumentsResponse>(`/api/knowledge/documents?${params.toString()}`);
  }

  async getDocument(documentId: string): Promise<KnowledgeDocument> {
    return apiClient.get<KnowledgeDocument>(`/api/knowledge/documents/${encodeURIComponent(documentId)}`);
  }

  async updateDocument(req: UpdateDocumentRequest): Promise<KnowledgeDocument> {
    const { document_id, ...payload } = req;
    return apiClient.patch<KnowledgeDocument>(
      `/api/knowledge/documents/${encodeURIComponent(document_id)}`,
      payload
    );
  }

  async deleteDocument(documentId: string): Promise<DeleteDocumentResponse> {
    return apiClient.delete<DeleteDocumentResponse>(`/api/knowledge/documents/${encodeURIComponent(documentId)}`);
  }

  async reingestDocument(documentId: string): Promise<ReingestDocumentResponse> {
    return apiClient.post<ReingestDocumentResponse>(
      `/api/knowledge/documents/${encodeURIComponent(documentId)}/reingest`
    );
  }
}

export const knowledgeHttpApi = new KnowledgeHttpApi();

