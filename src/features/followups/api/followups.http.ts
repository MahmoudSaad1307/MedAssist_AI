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

/** The contract's page addresses (api-contract.md, gateway table), the same as Mahmoud's gateway. */
export class FollowupsHttpApi implements FollowupsApi {
  /** M11: GET /api/followups/:id */
  async getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin> {
    return apiClient.get<FollowupCheckin>(
      `/api/followups/${encodeURIComponent(req.followup_id)}?patient_id=${encodeURIComponent(req.patient_id)}`
    );
  }

  /** M12: POST /api/followups/:id/reply (the check-in's id is in the address) */
  async submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse> {
    const { followup_id, ...reply } = req;
    return apiClient.post<SubmitFollowupResponse>(
      `/api/followups/${encodeURIComponent(followup_id)}/reply`,
      reply
    );
  }

  async listDoctorFollowups(
    req: ListDoctorFollowupsRequest
  ): Promise<ListDoctorFollowupsResponse> {
    const params = new URLSearchParams({ doctor_id: req.doctor_id });
    if (req.status) params.set('status', req.status);
    if (req.flagged_only) params.set('flagged_only', 'true');
    if (req.limit) params.set('limit', String(req.limit));

    // M13: GET /api/doctor/followups
    return apiClient.get<ListDoctorFollowupsResponse>(`/api/doctor/followups?${params.toString()}`);
  }

  async approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse> {
    return apiClient.post<ApprovalResponse>('/api/approvals', req);
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    return apiClient.post<TranscribeResponse>('/api/transcribe', req);
  }
}

export const followupsHttpApi = new FollowupsHttpApi();

