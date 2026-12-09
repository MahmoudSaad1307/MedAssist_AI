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
import { followupsHttpApi } from './followups.http';
import { executeApiCall } from '@/core/api/mock-runner';

class FollowupsService implements FollowupsApi {
  private run<T>(endpointId: string, mock: (api: FollowupsApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
    if (!__MOCKS_ENABLED__) {
      return http();
    }
    return executeApiCall(endpointId, async () => {
      const { followupsMockApi } = await import('./followups.mock');
      return mock(followupsMockApi);
    }, http);
  }

  async getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin> {
    return this.run('M11', (api) => api.getFollowup(req), () => followupsHttpApi.getFollowup(req));
  }

  async submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse> {
    return this.run('M12', (api) => api.submitFollowup(req), () => followupsHttpApi.submitFollowup(req));
  }

  async listDoctorFollowups(req: ListDoctorFollowupsRequest): Promise<ListDoctorFollowupsResponse> {
    return this.run('M13', (api) => api.listDoctorFollowups(req), () => followupsHttpApi.listDoctorFollowups(req));
  }

  async approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse> {
    return this.run('S4', (api) => api.approveFollowup(req), () => followupsHttpApi.approveFollowup(req));
  }

  async transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse> {
    return this.run('S6', (api) => api.transcribeAudio(req), () => followupsHttpApi.transcribeAudio(req));
  }
}

export const followupsApi = new FollowupsService();
