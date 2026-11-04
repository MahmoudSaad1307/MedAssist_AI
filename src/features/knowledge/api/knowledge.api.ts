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
} from '../models/knowledge';

export interface KnowledgeApi {
  searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse>;
  createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse>;
  listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse>;
  getDocument(documentId: string): Promise<KnowledgeDocument>;
  deleteDocument(documentId: string): Promise<DeleteDocumentResponse>;
  reingestDocument(documentId: string): Promise<ReingestDocumentResponse>;
}

