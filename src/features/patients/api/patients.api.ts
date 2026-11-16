import type {
  Patient,
  PatientDetail,
  PatientSummary,
  RegisterPatientRequest,
  ListPatientsRequest,
  ListPatientsResponse,
  GetPatientRequest,
  SummarizePatientRequest,
  ReadAloudRequest,
  ReadAloudResponse,
  ApproveSummaryRequest,
  ApproveSummaryResponse,
  GetBriefingRequest,
  DailyBriefing,
} from '../models/patient';

export interface PatientsApi {
  registerPatient(request: RegisterPatientRequest): Promise<Patient>;
  listPatients(request?: ListPatientsRequest): Promise<ListPatientsResponse>;
  getPatient(request: GetPatientRequest): Promise<PatientDetail>;
  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary>;
  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse>;
  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse>;
  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing>;
}

