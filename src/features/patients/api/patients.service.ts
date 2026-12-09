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
