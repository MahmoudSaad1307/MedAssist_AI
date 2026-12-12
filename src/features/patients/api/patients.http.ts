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

  updateMedicalHistory(request: UpdateHistoryRequest): Promise<MedicalHistoryItem> {
    const { patient_id, history_id, ...body } = request;
    return apiClient.put<MedicalHistoryItem>(`/api/patients/${patient_id}/history/${history_id}`, body);
  },

  async deleteMedicalHistory(request: DeleteHistoryRequest): Promise<void> {
    await apiClient.delete(`/api/patients/${request.patient_id}/history/${request.history_id}`);
  },

  addMedication(request: AddMedicationRequest): Promise<MedicationItem> {
    const { patient_id, ...body } = request;
    return apiClient.post<MedicationItem>(`/api/patients/${patient_id}/medications`, body);
  },

  updateMedication(request: UpdateMedicationRequest): Promise<MedicationItem> {
    const { patient_id, medication_id, ...body } = request;
    return apiClient.put<MedicationItem>(`/api/patients/${patient_id}/medications/${medication_id}`, body);
  },

  async deleteMedication(request: DeleteMedicationRequest): Promise<void> {
    await apiClient.delete(`/api/patients/${request.patient_id}/medications/${request.medication_id}`);
  },

  addVisit(request: AddVisitRequest): Promise<VisitItem> {
    const { patient_id, ...body } = request;
    return apiClient.post<VisitItem>(`/api/patients/${patient_id}/visits`, body);
  },

  updateVisit(request: UpdateVisitRequest): Promise<VisitItem> {
    const { patient_id, visit_id, ...body } = request;
    return apiClient.put<VisitItem>(`/api/patients/${patient_id}/visits/${visit_id}`, body);
  },

  async deleteVisit(request: DeleteVisitRequest): Promise<void> {
    await apiClient.delete(`/api/patients/${request.patient_id}/visits/${request.visit_id}`);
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

