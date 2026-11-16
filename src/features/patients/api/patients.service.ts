import type { PatientsApi } from './patients.api';
import { patientsMockApi } from './patients.mock';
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

export const patientsApi: PatientsApi = {
  registerPatient(request: RegisterPatientRequest): Promise<Patient> {
    return executeApiCall(
      'P1',
      () => patientsMockApi.registerPatient(request),
      () => patientsHttpApi.registerPatient(request)
    );
  },

  listPatients(request?: ListPatientsRequest): Promise<ListPatientsResponse> {
    return executeApiCall(
      'P2',
      () => patientsMockApi.listPatients(request),
      () => patientsHttpApi.listPatients(request)
    );
  },

  getPatient(request: GetPatientRequest): Promise<PatientDetail> {
    return executeApiCall(
      'P2',
      () => patientsMockApi.getPatient(request),
      () => patientsHttpApi.getPatient(request)
    );
  },

  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary> {
    return executeApiCall(
      'P3',
      () => patientsMockApi.summarizePatient(request),
      () => patientsHttpApi.summarizePatient(request)
    );
  },

  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse> {
    return executeApiCall(
      'P4',
      () => patientsMockApi.generateReadAloud(request),
      () => patientsHttpApi.generateReadAloud(request)
    );
  },

  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse> {
    return executeApiCall(
      'S4',
      () => patientsMockApi.approveSummary(request),
      () => patientsHttpApi.approveSummary(request)
    );
  },

  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing> {
    return executeApiCall(
      'P5',
      () => patientsMockApi.getDailyBriefing(request),
      () => patientsHttpApi.getDailyBriefing(request)
    );
  },
};

