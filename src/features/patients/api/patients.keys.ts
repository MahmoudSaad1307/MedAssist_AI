import type {
  ListPatientsRequest,
  GetPatientRequest,
  ReadAloudRequest,
  GetBriefingRequest,
} from '../models/patient';

export const patientsKeys = {
  all: ['patients'] as const,
  lists: () => [...patientsKeys.all, 'list'] as const,
  list: (filters?: ListPatientsRequest) => [...patientsKeys.lists(), filters ?? {}] as const,
  details: () => [...patientsKeys.all, 'detail'] as const,
  detail: (req: GetPatientRequest) => [...patientsKeys.details(), req.patient_id, req.language ?? 'default'] as const,
  readAloud: (req: ReadAloudRequest) =>
    [...patientsKeys.all, 'readaloud', req.patient_id, req.language, req.speed ?? 1.0] as const,
  briefings: () => [...patientsKeys.all, 'briefing'] as const,
  briefing: (req: GetBriefingRequest) => [...patientsKeys.briefings(), req.doctor_id, req.language] as const,
};

