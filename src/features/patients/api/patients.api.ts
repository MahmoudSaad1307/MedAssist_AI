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
  UpdateHistoryRequest,
  UpdateMedicationRequest,
  UpdateVisitRequest,
  DeleteHistoryRequest,
  DeleteMedicationRequest,
  DeleteVisitRequest,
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
  updateMedicalHistory(request: UpdateHistoryRequest): Promise<MedicalHistoryItem>;
  deleteMedicalHistory(request: DeleteHistoryRequest): Promise<void>;
  addMedication(request: AddMedicationRequest): Promise<MedicationItem>;
  updateMedication(request: UpdateMedicationRequest): Promise<MedicationItem>;
  deleteMedication(request: DeleteMedicationRequest): Promise<void>;
  addVisit(request: AddVisitRequest): Promise<VisitItem>;
  updateVisit(request: UpdateVisitRequest): Promise<VisitItem>;
  deleteVisit(request: DeleteVisitRequest): Promise<void>;
  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary>;
  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse>;
  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse>;
  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing>;
}

