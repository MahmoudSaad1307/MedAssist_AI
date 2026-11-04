import type { FollowupsApi } from './followups.api';
import type {
  FollowupCheckin,
  GetFollowupRequest,
  SubmitFollowupRequest,
  SubmitFollowupResponse,
  ListDoctorFollowupsRequest,
  ListDoctorFollowupsResponse,
  ApprovalRequest,
  ApprovalResponse,
  TranscribeRequest,
  TranscribeResponse,
} from '../models/followup';
import { apiClient } from '@/core/api/api-client';

export class FollowupsHttpApi implements FollowupsApi {
  async getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin> {
    return apiClient.get<FollowupCheckin>(
      `/api/followups?followup_id=${encodeURIComponent(req.followup_id)}&patient_id=${encodeURIComponent(req.patient_id)}`
    );
  }

  async submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse> {
    return apiClient.post<SubmitFollowupResponse>('/api/followups/reply', req);
  }

  async listDoctorFollowups(
    req: ListDoctorFollowupsRequest
  ): Promise<ListDoctorFollowupsResponse> {
    const params = new URLSearchParams();
    if (req.status) params.set('status', req.status);
    if (req.flagged_only) params.set('flagged_only', 'true');
    if (req.limit) params.set('limit', String(req.limit));

    return apiClient.get<ListDoctorFollowupsResponse>(`/api/followups/doctor-list?${params.toString()}`);
  }

  async approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse> {
    return apiClient.post<ApprovalResponse>('/api/approvals', req);
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    return apiClient.post<TranscribeResponse>('/api/transcribe', req);
  }
}

export const followupsHttpApi = new FollowupsHttpApi();

