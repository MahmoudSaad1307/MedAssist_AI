import { apiClient } from '@/core/api/api-client';
import type { PatientsApi } from './patients.api';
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

export const patientsHttpApi: PatientsApi = {
  registerPatient(request: RegisterPatientRequest): Promise<Patient> {
    return apiClient.post<Patient>('/api/patients', request);
  },

  listPatients(request?: ListPatientsRequest): Promise<ListPatientsResponse> {
    return apiClient.get<ListPatientsResponse>('/api/patients', {
      params: {
        search: request?.search ?? null,
        limit: request?.limit ?? 50,
      },
    });
  },

  getPatient(request: GetPatientRequest): Promise<PatientDetail> {
    return apiClient.get<PatientDetail>(`/api/patients/${request.patient_id}`, {
      params: {
        language: request.language ?? null,
      },
    });
  },

  addMedicalHistory(request: AddHistoryRequest): Promise<MedicalHistoryItem> {
    const { patient_id, ...body } = request;
    return apiClient.post<MedicalHistoryItem>(`/api/patients/${patient_id}/history`, body);
  },

  addMedication(request: AddMedicationRequest): Promise<MedicationItem> {
    const { patient_id, ...body } = request;
    return apiClient.post<MedicationItem>(`/api/patients/${patient_id}/medications`, body);
  },

  addVisit(request: AddVisitRequest): Promise<VisitItem> {
    const { patient_id, ...body } = request;
    return apiClient.post<VisitItem>(`/api/patients/${patient_id}/visits`, body);
  },

  summarizePatient(request: SummarizePatientRequest): Promise<PatientSummary> {
    return apiClient.post<PatientSummary>(
      `/api/patients/${request.patient_id}/summary`,
      { language: request.language },
      { timeoutMs: 60000 }
    );
  },

  generateReadAloud(request: ReadAloudRequest): Promise<ReadAloudResponse> {
    return apiClient.post<ReadAloudResponse>(
      `/api/patients/${request.patient_id}/readaloud`,
      {
        language: request.language,
        speed: request.speed ?? 1.0,
      },
      { timeoutMs: 60000 }
    );
  },

  approveSummary(request: ApproveSummaryRequest): Promise<ApproveSummaryResponse> {
    return apiClient.post<ApproveSummaryResponse>('/api/approvals', request);
  },

  getDailyBriefing(request: GetBriefingRequest): Promise<DailyBriefing> {
    return apiClient.get<DailyBriefing>('/api/doctor/briefing', {
      params: {
        doctor_id: request.doctor_id,
        language: request.language,
        refresh: request.refresh ? true : null,
      },
      timeoutMs: 60000,
    });
  },
};

