import type {
  KnowledgeSearchRequest,
  ListDocumentsRequest,
} from '../models/knowledge';

export const knowledgeKeys = {
  all: ['knowledge'] as const,
  searches: () => [...knowledgeKeys.all, 'search'] as const,
  search: (req: KnowledgeSearchRequest) => [...knowledgeKeys.searches(), req] as const,
  documents: () => [...knowledgeKeys.all, 'documents'] as const,
  documentList: (params: ListDocumentsRequest) => [...knowledgeKeys.documents(), 'list', params] as const,
  document: (documentId: string) => [...knowledgeKeys.documents(), 'detail', documentId] as const,
};

