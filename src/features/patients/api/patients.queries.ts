import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { patientsApi } from './patients.service';
import { patientsKeys } from './patients.keys';
import type {
  ListPatientsRequest,
  GetPatientRequest,
  RegisterPatientRequest,
  SummarizePatientRequest,
  ReadAloudRequest,
  ApproveSummaryRequest,
  AddHistoryRequest,
  AddMedicationRequest,
  AddVisitRequest,
  GetBriefingRequest,
} from '../models/patient';

export function usePatientsList(req?: ListPatientsRequest, enabled = true) {
  return useQuery({
    queryKey: patientsKeys.list(req),
    queryFn: () => patientsApi.listPatients(req),
    enabled,
    staleTime: 1000 * 60,
  });
}

export function usePatientDetail(req: GetPatientRequest, enabled = true) {
  return useQuery({
    queryKey: patientsKeys.detail(req),
    queryFn: () => patientsApi.getPatient(req),
    enabled: enabled && Boolean(req.patient_id),
    staleTime: 1000 * 30,
  });
}

export function useRegisterPatient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: RegisterPatientRequest) => patientsApi.registerPatient(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.lists() });
    },
  });
}

export function useAddMedicalHistory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: AddHistoryRequest) => patientsApi.addMedicalHistory(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.details() });
    },
  });
}

export function useAddMedication() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: AddMedicationRequest) => patientsApi.addMedication(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.details() });
      void queryClient.invalidateQueries({ queryKey: patientsKeys.briefings() });
    },
  });
}

export function useAddVisit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: AddVisitRequest) => patientsApi.addVisit(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.details() });
      void queryClient.invalidateQueries({ queryKey: patientsKeys.briefings() });
    },
  });
}

export function useSummarizePatient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: SummarizePatientRequest) => patientsApi.summarizePatient(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.details() });
      void queryClient.invalidateQueries({ queryKey: patientsKeys.briefings() });
    },
  });
}

export function useApprovePatientSummary() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: ApproveSummaryRequest) => patientsApi.approveSummary(req),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: patientsKeys.details() });
      void queryClient.invalidateQueries({ queryKey: patientsKeys.briefings() });
    },
  });
}

export function useReadAloudRecord(req: ReadAloudRequest, enabled = true) {
  return useQuery({
    queryKey: patientsKeys.readAloud(req),
    queryFn: () => patientsApi.generateReadAloud(req),
    enabled: enabled && Boolean(req.patient_id),
    retry: false,
  });
}

export function useDailyBriefing(req: GetBriefingRequest, enabled = true) {
  return useQuery({
    queryKey: patientsKeys.briefing(req),
    queryFn: () => patientsApi.getDailyBriefing(req),
    enabled: enabled && Boolean(req.doctor_id),
    staleTime: 1000 * 60,
  });
}

export function useRefreshDailyBriefing() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (req: GetBriefingRequest) =>
      patientsApi.getDailyBriefing({ ...req, refresh: true }),
    onSuccess: (data, variables) => {
      queryClient.setQueryData(
        patientsKeys.briefing({
          doctor_id: variables.doctor_id,
          language: variables.language,
        }),
        data
      );
    },
  });
}

