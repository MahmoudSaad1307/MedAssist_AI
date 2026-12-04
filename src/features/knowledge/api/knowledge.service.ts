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
import { knowledgeMockApi } from './knowledge.mock';
import { knowledgeHttpApi } from './knowledge.http';
import { executeApiCall } from '@/core/api/mock-runner';

class KnowledgeService implements KnowledgeApi {
  async searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse> {
    return executeApiCall('N1', () => knowledgeMockApi.searchKnowledge(req), () =>
      knowledgeHttpApi.searchKnowledge(req)
    );
  }

  async answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse> {
    return executeApiCall('N1', () => knowledgeMockApi.answerKnowledge(req), () =>
      knowledgeHttpApi.answerKnowledge(req)
    );
  }

  async uploadFile(file: File): Promise<UploadKnowledgeFileResponse> {
    return executeApiCall('N2', () => knowledgeMockApi.uploadFile(file), () =>
      knowledgeHttpApi.uploadFile(file)
    );
  }

  async createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse> {
    return executeApiCall('N2', () => knowledgeMockApi.createDocument(req), () =>
      knowledgeHttpApi.createDocument(req)
    );
  }

  async listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse> {
    return executeApiCall('N3', () => knowledgeMockApi.listDocuments(req), () =>
      knowledgeHttpApi.listDocuments(req)
    );
  }

  async getDocument(documentId: string): Promise<KnowledgeDocument> {
    return executeApiCall('N4', () => knowledgeMockApi.getDocument(documentId), () =>
      knowledgeHttpApi.getDocument(documentId)
    );
  }

  async deleteDocument(documentId: string): Promise<DeleteDocumentResponse> {
    return executeApiCall('N5', () => knowledgeMockApi.deleteDocument(documentId), () =>
      knowledgeHttpApi.deleteDocument(documentId)
    );
  }

  async reingestDocument(documentId: string): Promise<ReingestDocumentResponse> {
    return executeApiCall('N6', () => knowledgeMockApi.reingestDocument(documentId), () =>
      knowledgeHttpApi.reingestDocument(documentId)
    );
  }
}

export const knowledgeApi = new KnowledgeService();

