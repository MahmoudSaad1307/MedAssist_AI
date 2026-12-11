import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { educationApi } from './education.service';
import { educationKeys } from './education.keys';
import type {
  ListContentRequest,
  GetContentRequest,
  GenerateContentRequest,
  ListPendingRequest,
  ApprovalRequest,
} from '../models/education';

export function useEducationList(req: ListContentRequest) {
  return useQuery({
    queryKey: educationKeys.list(req),
    queryFn: () => educationApi.listContent(req),
    staleTime: 1000 * 60 * 2,
  });
}

export function useEducationContent(req: GetContentRequest, enabled = true) {
  return useQuery({
    queryKey: educationKeys.detail(req.content_id, req.audience),
    queryFn: () => educationApi.getContent(req),
    enabled: enabled && Boolean(req.content_id),
    staleTime: 1000 * 60 * 5,
  });
}

export function usePendingReviews(req: ListPendingRequest) {
  return useQuery({
    queryKey: educationKeys.pendingList(req),
    queryFn: () => educationApi.listPendingReview(req),
    staleTime: 1000 * 30,
    refetchInterval: (query) => {
      const data = query.state.data;
      if (!data) return false;
      const hasGeneratingAudio = data.items.some((item) => item.audio_status === 'generating');
      return hasGeneratingAudio ? 3000 : false;
    },
  });
}

export function useGenerateContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: GenerateContentRequest) => educationApi.generateContent(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: educationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: educationKeys.pending() });
    },
  });
}

export function useApproveContent() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: ApprovalRequest) => educationApi.approveContent(req),
    onSuccess: (_, variables) => {
      void queryClient.invalidateQueries({ queryKey: educationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: educationKeys.pending() });
      void queryClient.invalidateQueries({
        queryKey: educationKeys.details(),
      });
      // Invalidate the specific item
      void queryClient.invalidateQueries({
        queryKey: educationKeys.detail(variables.entity_id, 'doctor'),
      });
    },
  });
}

export function useRegenerateMedia() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (contentId: string) => educationApi.regenerateMedia(contentId),
    onSuccess: (_, contentId) => {
      void queryClient.invalidateQueries({ queryKey: educationKeys.pending() });
      void queryClient.invalidateQueries({ queryKey: educationKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: educationKeys.detail(contentId, 'doctor') });
    },
  });
}

