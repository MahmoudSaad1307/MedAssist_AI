import type { KnowledgeApi } from './knowledge.api';
import type {
  KnowledgeSearchRequest,
  KnowledgeSearchResponse,
  CreateDocumentRequest,
  CreateDocumentResponse,
  ListDocumentsRequest,
  ListDocumentsResponse,
  KnowledgeDocument,
  DeleteDocumentResponse,
  ReingestDocumentResponse,
  UploadKnowledgeFileResponse,
  KnowledgeAnswerResponse,
} from '../models/knowledge';
import { apiClient } from '@/core/api/api-client';

export class KnowledgeHttpApi implements KnowledgeApi {
  async searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    return apiClient.post<KnowledgeSearchResponse>('/api/knowledge/search', req, { timeoutMs: 30000 });
  }

  async answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse> {
    return apiClient.post<KnowledgeAnswerResponse>('/api/knowledge/answer', req, { timeoutMs: 60000 });
  }

  async uploadFile(file: File): Promise<UploadKnowledgeFileResponse> {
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

