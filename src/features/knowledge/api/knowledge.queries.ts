import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { knowledgeApi } from './knowledge.service';
import { knowledgeKeys } from './knowledge.keys';
import type {
  KnowledgeSearchRequest,
  CreateDocumentRequest,
  UpdateDocumentRequest,
  ListDocumentsRequest,
} from '../models/knowledge';

export function useKnowledgeSearch(req: KnowledgeSearchRequest, enabled = false) {
  return useQuery({
    queryKey: knowledgeKeys.search(req),
    queryFn: () => knowledgeApi.searchKnowledge(req),
    enabled: enabled && Boolean(req.query.trim()),
    staleTime: 1000 * 60 * 5,
  });
}

export function useKnowledgeAnswer() {
  return useMutation({
    mutationFn: (req: KnowledgeSearchRequest) => knowledgeApi.answerKnowledge(req),
  });
}

export function useUploadKnowledgeFile() {
  return useMutation({
    mutationFn: (file: File) => knowledgeApi.uploadFile(file),
  });
}

export function useDocuments(params: ListDocumentsRequest) {
  return useQuery({
    queryKey: knowledgeKeys.documentList(params),
    queryFn: () => knowledgeApi.listDocuments(params),
    staleTime: 1000 * 10,
    // Auto-poll every 2 seconds while any document is in progress!
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const hasInProgress = data.items.some(
        (doc) =>
          doc.status === 'uploaded' ||
          doc.status === 'extracting' ||
          doc.status === 'chunking' ||
          doc.status === 'embedding'
      );
      return hasInProgress ? 2000 : false;
    },
  });
}

export function useDocument(documentId: string, enabled = true) {
  return useQuery({
    queryKey: knowledgeKeys.document(documentId),
    queryFn: () => knowledgeApi.getDocument(documentId),
    enabled: enabled && Boolean(documentId),
  });
}

export function useCreateDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: CreateDocumentRequest) => knowledgeApi.createDocument(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: knowledgeKeys.documents() });
    },
  });
}

export function useUpdateDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: UpdateDocumentRequest) => knowledgeApi.updateDocument(req),
    onSuccess: (updated) => {
      void queryClient.invalidateQueries({ queryKey: knowledgeKeys.documents() });
      void queryClient.invalidateQueries({ queryKey: knowledgeKeys.document(updated.document_id) });
    },
  });
}

export function useDeleteDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (documentId: string) => knowledgeApi.deleteDocument(documentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: knowledgeKeys.documents() });
    },
  });
}

export function useReingestDocument() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (documentId: string) => knowledgeApi.reingestDocument(documentId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: knowledgeKeys.documents() });
    },
  });
}

