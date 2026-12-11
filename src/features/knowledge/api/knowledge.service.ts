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
import { knowledgeHttpApi } from './knowledge.http';
import { executeApiCall } from '@/core/api/mock-runner';

class KnowledgeService implements KnowledgeApi {
  private run<T>(endpointId: string, mock: (api: KnowledgeApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    if (!__MOCKS_ENABLED__) {
      return http();
    }
    return executeApiCall(endpointId, async () => {
      const { knowledgeMockApi } = await import('./knowledge.mock');
      return mock(knowledgeMockApi);
    }, http);
  }

  async searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    return this.run('N1', (api) => api.searchKnowledge(req), () => knowledgeHttpApi.searchKnowledge(req));
  }

  async answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse> {
    return this.run('N1', (api) => api.answerKnowledge(req), () => knowledgeHttpApi.answerKnowledge(req));
  }

  async uploadFile(file: File): Promise<UploadKnowledgeFileResponse> {
    return this.run('N2', (api) => api.uploadFile(file), () => knowledgeHttpApi.uploadFile(file));
  }

  async createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    return this.run('N2', (api) => api.createDocument(req), () => knowledgeHttpApi.createDocument(req));
  }

  async listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse> {
    return this.run('N3', (api) => api.listDocuments(req), () => knowledgeHttpApi.listDocuments(req));
  }

  async getDocument(documentId: string): Promise<KnowledgeDocument> {
    return this.run('N4', (api) => api.getDocument(documentId), () => knowledgeHttpApi.getDocument(documentId));
  }

  async updateDocument(req: UpdateDocumentRequest): Promise<KnowledgeDocument> {
    return this.run('N4', (api) => api.updateDocument(req), () => knowledgeHttpApi.updateDocument(req));
  }

  async deleteDocument(documentId: string): Promise<DeleteDocumentResponse> {
    return this.run('N5', (api) => api.deleteDocument(documentId), () => knowledgeHttpApi.deleteDocument(documentId));
  }

  async reingestDocument(documentId: string): Promise<ReingestDocumentResponse> {
    return this.run('N6', (api) => api.reingestDocument(documentId), () => knowledgeHttpApi.reingestDocument(documentId));
  }
}

export const knowledgeApi = new KnowledgeService();
