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

export interface KnowledgeApi {
  searchKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeSearchResponse>;
  answerKnowledge(req: KnowledgeSearchRequest): Promise<KnowledgeAnswerResponse>;
  uploadFile(file: File): Promise<UploadKnowledgeFileResponse>;
  createDocument(req: CreateDocumentRequest): Promise<CreateDocumentResponse>;
  listDocuments(req: ListDocumentsRequest): Promise<ListDocumentsResponse>;
  getDocument(documentId: string): Promise<KnowledgeDocument>;
  updateDocument(req: UpdateDocumentRequest): Promise<KnowledgeDocument>;
  deleteDocument(documentId: string): Promise<DeleteDocumentResponse>;
  reingestDocument(documentId: string): Promise<ReingestDocumentResponse>;
}

