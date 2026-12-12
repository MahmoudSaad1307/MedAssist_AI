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
  AddHistoryRequest,
  AddMedicationRequest,
  AddVisitRequest,
  MedicalHistoryItem,
  MedicationItem,
  VisitItem,
  GetBriefingRequest,
  DailyBriefing,
} from '../models/patient';

export interface PatientsApi {
  registerPatient(request: RegisterPatientRequest): Promise<Patient>;
  listPatients(request?: ListPatientsRequest): Promise<ListPatientsResponse>;
  getPatient(request: GetPatientRequest): Promise<PatientDetail>;
  addMedicalHistory(request: AddHistoryRequest): Promise<MedicalHistoryItem>;
  addMedication(request: AddMedicationRequest): Promise<MedicationItem>;
  addVisit(request: AddVisitRequest): Promise<VisitItem>;
  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary>;
  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse>;
  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse>;
  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing>;
}

