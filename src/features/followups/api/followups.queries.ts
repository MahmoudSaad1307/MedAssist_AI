import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { followupsApi } from './followups.service';
import { followupKeys } from './followups.keys';
import type {
  GetFollowupRequest,
  SubmitFollowupRequest,
  ListDoctorFollowupsRequest,
  ApprovalRequest,
  TranscribeRequest,
} from '../models/followup';

export function useFollowupCheckin(req: GetFollowupRequest, enabled = true) {
  return useQuery({
    queryKey: followupKeys.checkin(req),
    queryFn: () => followupsApi.getFollowup(req),
    enabled: enabled && Boolean(req.followup_id && req.patient_id),
    staleTime: 1000 * 60 * 2,
  });
}

export function useSubmitFollowup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: SubmitFollowupRequest) => followupsApi.submitFollowup(req),
    onSuccess: (_, req) => {
      void queryClient.invalidateQueries({
        queryKey: followupKeys.checkin({ followup_id: req.followup_id, patient_id: req.patient_id }),
      });
      void queryClient.invalidateQueries({ queryKey: followupKeys.doctorLists() });
    },
  });
}

export function useDoctorFollowups(params: ListDoctorFollowupsRequest) {
  return useQuery({
    queryKey: followupKeys.doctorList(params),
    queryFn: () => followupsApi.listDoctorFollowups(params),
    staleTime: 1000 * 30,
    // New answers, flags and AI summaries show without reloading the page.
    refetchInterval: 1000 * 30,
  });
}

export function useApproveFollowup() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (req: ApprovalRequest) => followupsApi.approveFollowup(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: followupKeys.doctorLists() });
    },
  });
}

export function useTranscribeAudio() {
  return useMutation({
    mutationFn: (req: TranscribeRequest) => followupsApi.transcribeAudio(req),
  });
}

