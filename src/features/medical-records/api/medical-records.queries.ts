import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { medicalRecordsApi } from './medical-records.service';
import { medicalRecordsKeys } from './medical-records.keys';
import type {
  DocumentFilters,
  ExplanationDecisionRequest,
  ExplanationGenerationRequest,
  ReviewSubmission,
  UploadDocumentInput,
} from '../models/medical-records';

export function useDocuments(filters: DocumentFilters = {}) {
  return useQuery({
    queryKey: medicalRecordsKeys.documentList(filters),
    queryFn: () => medicalRecordsApi.listDocuments(filters),
    staleTime: 10_000,
    refetchInterval: (query) => {
      const documents = query.state.data?.items ?? [];
      return documents.some((document) =>
        document.status === 'uploaded' || document.status === 'processing'
      ) ? 2_000 : false;
    },
  });
}

export function useDocument(documentId: string, enabled = true) {
  return useQuery({
    queryKey: medicalRecordsKeys.document(documentId),
    queryFn: () => medicalRecordsApi.getDocument(documentId),
    enabled: enabled && Boolean(documentId),
  });
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  const controllerRef = useRef<AbortController | null>(null);
  const [progress, setProgress] = useState<number | null>(null);
  const mutation = useMutation({
    mutationFn: (input: UploadDocumentInput) => {
      const controller = new AbortController();
      controllerRef.current = controller;
      setProgress(0);
      return medicalRecordsApi.uploadDocument({
        ...input,
        signal: controller.signal,
        on_progress: setProgress,
      });
    },
    onSuccess: (document) => {
      queryClient.setQueryData(medicalRecordsKeys.document(document.document_id), document);
      void queryClient.invalidateQueries({ queryKey: medicalRecordsKeys.documents() });
    },
    onSettled: () => {
      controllerRef.current = null;
    },
  });
  return {
    ...mutation,
    progress,
    cancel: () => controllerRef.current?.abort(),
  };
}

export function useRetryDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (documentId: string) => medicalRecordsApi.retryDocument(documentId),
    onSuccess: (document) => {
      queryClient.setQueryData(medicalRecordsKeys.document(document.document_id), document);
      void queryClient.invalidateQueries({ queryKey: medicalRecordsKeys.documents() });
    },
  });
}

export function useDocumentExtractions(documentId: string, enabled = true) {
  return useQuery({
    queryKey: medicalRecordsKeys.extractions(documentId),
    queryFn: () => medicalRecordsApi.getDocumentExtractions(documentId),
    enabled: enabled && Boolean(documentId),
  });
}

export function useSubmitReview() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (submission: ReviewSubmission) => medicalRecordsApi.submitReview(submission),
    onSuccess: (extraction) => {
      void queryClient.invalidateQueries({ queryKey: medicalRecordsKeys.extractions(extraction.document_id) });
      void queryClient.invalidateQueries({ queryKey: medicalRecordsKeys.observations(extraction.patient_id) });
      void queryClient.invalidateQueries({ queryKey: medicalRecordsKeys.all });
    },
  });
}

export function useValidatedObservations(patientId: string, enabled = true) {
  return useQuery({
    queryKey: medicalRecordsKeys.observations(patientId),
    queryFn: () => medicalRecordsApi.getValidatedObservations(patientId),
    enabled: enabled && Boolean(patientId),
  });
}

export function useTrend(patientId: string, canonicalTestKey: string, enabled = true) {
  return useQuery({
    queryKey: medicalRecordsKeys.trend(patientId, canonicalTestKey),
    queryFn: () => medicalRecordsApi.getTrend(patientId, canonicalTestKey),
    enabled: enabled && Boolean(patientId) && Boolean(canonicalTestKey),
  });
}

export function useExplanation(
  patientId: string,
  documentId: string,
  enabled = true,
  language?: ExplanationGenerationRequest['language'],
) {
  return useQuery({
    queryKey: medicalRecordsKeys.explanation(patientId, documentId, language),
    queryFn: () => medicalRecordsApi.getExplanation(patientId, documentId, language),
    enabled: enabled && Boolean(patientId) && Boolean(documentId),
    // 403 CONTENT_NOT_APPROVED is an expected answer for patients, not a transient failure.
    retry: false,
  });
}

export function useGenerateExplanation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ExplanationGenerationRequest) => medicalRecordsApi.generateExplanation(request),
    onSuccess: (explanation) => {
      void queryClient.invalidateQueries({
        queryKey: medicalRecordsKeys.explanation(explanation.patient_id, explanation.document_id),
      });
    },
  });
}

export function useDecideExplanation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (request: ExplanationDecisionRequest) => medicalRecordsApi.decideExplanation(request),
    onSuccess: ({ explanation }) => {
      void queryClient.invalidateQueries({
        queryKey: medicalRecordsKeys.explanation(explanation.patient_id, explanation.document_id),
      });
    },
  });
}
