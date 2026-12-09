import type { DocumentFilters } from '../models/medical-records';

export const medicalRecordsKeys = {
  all: ['medical-records'] as const,
  documents: () => [...medicalRecordsKeys.all, 'documents'] as const,
  documentList: (filters: DocumentFilters) => [...medicalRecordsKeys.documents(), 'list', filters] as const,
  document: (documentId: string) => [...medicalRecordsKeys.documents(), 'detail', documentId] as const,
  extractions: (documentId: string) => [...medicalRecordsKeys.all, 'extractions', documentId] as const,
  observations: (patientId: string) => [...medicalRecordsKeys.all, 'observations', patientId] as const,
  trend: (patientId: string, canonicalTestKey: string) =>
    [...medicalRecordsKeys.all, 'trend', patientId, canonicalTestKey] as const,
  explanation: (patientId: string, documentId: string, language?: string) =>
    (language === undefined
      ? [...medicalRecordsKeys.all, 'explanation', patientId, documentId]
      : [...medicalRecordsKeys.all, 'explanation', patientId, documentId, language]) as readonly string[],
};
