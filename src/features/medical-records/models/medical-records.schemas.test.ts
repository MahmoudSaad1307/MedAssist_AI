import { describe, expect, it } from 'vitest';
import {
  ExplanationSchema,
  LabExtractionSchema,
  MedicalDocumentSchema,
  ValidatedObservationSchema,
} from './medical-records.schemas';
import { INITIAL_LAB_EXTRACTIONS, INITIAL_MEDICAL_DOCUMENTS } from '../mocks/medical-records.data';

describe('medical-records wire schemas', () => {
  it('accepts synthetic documents and extractions using the snake_case contract', () => {
    expect(MedicalDocumentSchema.parse(INITIAL_MEDICAL_DOCUMENTS[0])).toEqual(INITIAL_MEDICAL_DOCUMENTS[0]);
    expect(LabExtractionSchema.parse(INITIAL_LAB_EXTRACTIONS[0])).toEqual(INITIAL_LAB_EXTRACTIONS[0]);
  });

  it('requires explicit nullable fields and rejects unknown fields', () => {
    const document = INITIAL_MEDICAL_DOCUMENTS[0];
    expect(MedicalDocumentSchema.safeParse({ ...document, page_count: undefined }).success).toBe(false);
    expect(MedicalDocumentSchema.safeParse({ ...document, unexpected: 'field' }).success).toBe(false);
  });

  it('validates nullable report dates using the YYYY-MM-DD wire format', () => {
    const extraction = INITIAL_LAB_EXTRACTIONS[0];
    expect(LabExtractionSchema.safeParse({ ...extraction, report_date: null }).success).toBe(true);
    expect(LabExtractionSchema.safeParse({ ...extraction, report_date: '06-11-2026' }).success).toBe(false);
    expect(LabExtractionSchema.safeParse({ ...extraction, report_date: '2026-13-99' }).success).toBe(false);
  });

  it('accepts qualitative values and one-sided reference ranges', () => {
    expect(LabExtractionSchema.safeParse(INITIAL_LAB_EXTRACTIONS[3]).success).toBe(true);
    expect(LabExtractionSchema.safeParse(INITIAL_LAB_EXTRACTIONS[4]).success).toBe(true);
  });

  it('rejects non-finite numeric observations and invalid confidence', () => {
    const extraction = INITIAL_LAB_EXTRACTIONS[0];
    expect(LabExtractionSchema.safeParse({ ...extraction, confidence: 1.1 }).success).toBe(false);
    expect(ValidatedObservationSchema.safeParse({
      observation_id: 'obs_x', patient_id: 'p', document_id: 'd', result_id: 'r',
      canonical_test_key: 'glucose', test_name: 'Glucose', value_number: Number.NaN,
      unit: 'mg/dL', low: 70, high: 99, observed_on: '2026-11-06', range_status: 'within_range',
    }).success).toBe(false);
  });

  it('validates explanation approval status and source objects', () => {
    expect(ExplanationSchema.safeParse({
      explanation_id: 'e1', patient_id: 'p1', document_id: 'd1', language: 'en', text: 'Draft',
      sources: [], review_status: 'pending', reviewed_by: null, reviewed_at: null,
    }).success).toBe(true);
  });
});
