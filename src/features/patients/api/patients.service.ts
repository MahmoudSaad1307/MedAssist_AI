import type { PatientsApi } from './patients.api';
import { patientsHttpApi } from './patients.http';
import { executeApiCall } from '@/core/api/mock-runner';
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

function run<T>(endpointId: string, mock: (api: PatientsApi) => Promise<T>, http: () => Promise<T>): Promise<T> {
  if (!__MOCKS_ENABLED__) {
    return http();
  }
  return executeApiCall(endpointId, async () => {
    const { patientsMockApi } = await import('./patients.mock');
    return mock(patientsMockApi);
  }, http);
}

export const patientsApi: PatientsApi = {
  registerPatient(request: RegisterPatientRequest): Promise<Patient> {
    return run('P1', (api) => api.registerPatient(request), () => patientsHttpApi.registerPatient(request));
  },

  listPatients(request?: ListPatientsRequest): Promise<ListPatientsResponse> {
    return run('P2', (api) => api.listPatients(request), () => patientsHttpApi.listPatients(request));
  },

  getPatient(request: GetPatientRequest): Promise<PatientDetail> {
    return run('P2', (api) => api.getPatient(request), () => patientsHttpApi.getPatient(request));
  },

  addMedicalHistory(request: AddHistoryRequest): Promise<MedicalHistoryItem> {
    return run('P2', (api) => api.addMedicalHistory(request), () => patientsHttpApi.addMedicalHistory(request));
  },

  updateMedicalHistory(request: UpdateHistoryRequest): Promise<MedicalHistoryItem> {
    return run('P2', (api) => api.updateMedicalHistory(request), () => patientsHttpApi.updateMedicalHistory(request));
  },

  deleteMedicalHistory(request: DeleteHistoryRequest): Promise<void> {
    return run('P2', (api) => api.deleteMedicalHistory(request), () => patientsHttpApi.deleteMedicalHistory(request));
  },

  addMedication(request: AddMedicationRequest): Promise<MedicationItem> {
    return run('P2', (api) => api.addMedication(request), () => patientsHttpApi.addMedication(request));
  },

  updateMedication(request: UpdateMedicationRequest): Promise<MedicationItem> {
    return run('P2', (api) => api.updateMedication(request), () => patientsHttpApi.updateMedication(request));
  },

  deleteMedication(request: DeleteMedicationRequest): Promise<void> {
    return run('P2', (api) => api.deleteMedication(request), () => patientsHttpApi.deleteMedication(request));
  },

  addVisit(request: AddVisitRequest): Promise<VisitItem> {
    return run('P2', (api) => api.addVisit(request), () => patientsHttpApi.addVisit(request));
  },

  updateVisit(request: UpdateVisitRequest): Promise<VisitItem> {
    return run('P2', (api) => api.updateVisit(request), () => patientsHttpApi.updateVisit(request));
  },

  deleteVisit(request: DeleteVisitRequest): Promise<void> {
    return run('P2', (api) => api.deleteVisit(request), () => patientsHttpApi.deleteVisit(request));
  },

  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary> {
    return run('P3', (api) => api.summarizePatient(request), () => patientsHttpApi.summarizePatient(request));
  },

  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse> {
    return run('P4', (api) => api.generateReadAloud(request), () => patientsHttpApi.generateReadAloud(request));
  },

  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse> {
    return run('S4', (api) => api.approveSummary(request), () => patientsHttpApi.approveSummary(request));
  },

  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing> {
    return run('P5', (api) => api.getDailyBriefing(request), () => patientsHttpApi.getDailyBriefing(request));
  },
};
