import type {
  GetFollowupRequest,
  ListDoctorFollowupsRequest,
} from '../models/followup';

export const followupKeys = {
  all: ['followups'] as const,
  checkin: (req: GetFollowupRequest) => [...followupKeys.all, 'checkin', req.followup_id, req.patient_id] as const,
  doctorLists: () => [...followupKeys.all, 'doctor-list'] as const,
  doctorList: (params: ListDoctorFollowupsRequest) => [...followupKeys.doctorLists(), params] as const,
};

