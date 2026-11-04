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
import { followupsMockApi } from './followups.mock';
import { followupsHttpApi } from './followups.http';
import { executeApiCall } from '@/core/api/mock-runner';

class FollowupsService implements FollowupsApi {
  async getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin> {
    return executeApiCall('M11', () => followupsMockApi.getFollowup(req), () =>
      followupsHttpApi.getFollowup(req)
    );
  }

  async submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse> {
    return executeApiCall('M12', () => followupsMockApi.submitFollowup(req), () =>
      followupsHttpApi.submitFollowup(req)
    );
  }

  async listDoctorFollowups(
    req: ListDoctorFollowupsRequest
  ): Promise<ListDoctorFollowupsResponse> {
    return executeApiCall('M13', () => followupsMockApi.listDoctorFollowups(req), () =>
      followupsHttpApi.listDoctorFollowups(req)
    );
  }

  async approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse> {
    return executeApiCall('S4', () => followupsMockApi.approveFollowup(req), () =>
      followupsHttpApi.approveFollowup(req)
    );
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    return executeApiCall('S6', () => followupsMockApi.transcribeAudio(req), () =>
      followupsHttpApi.transcribeAudio(req)
    );
  }
}

export const followupsApi = new FollowupsService();

