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

export interface FollowupsApi {
  getFollowup(req: GetFollowupRequest): Promise<FollowupCheckin>;
  submitFollowup(req: SubmitFollowupRequest): Promise<SubmitFollowupResponse>;
  listDoctorFollowups(req: ListDoctorFollowupsRequest): Promise<ListDoctorFollowupsResponse>;
  approveFollowup(req: ApprovalRequest): Promise<ApprovalResponse>;
  transcribeAudio(req: TranscribeRequest): Promise<TranscribeResponse>;
}

