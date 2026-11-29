import { describe, expect, it } from 'vitest';
import { medicalRecordsKeys } from './medical-records.keys';

describe('medicalRecordsKeys', () => {
  it('keeps document, extraction, observation, trend and explanation keys under one root', () => {
    expect(medicalRecordsKeys.documentList({ patient_id: 'p1' })[0]).toBe('medical-records');
    expect(medicalRecordsKeys.document('d1')[0]).toBe('medical-records');
    expect(medicalRecordsKeys.extractions('d1')[0]).toBe('medical-records');
    expect(medicalRecordsKeys.observations('p1')[0]).toBe('medical-records');
    expect(medicalRecordsKeys.trend('p1', 'glucose')[0]).toBe('medical-records');
    expect(medicalRecordsKeys.explanation('p1', 'd1')[0]).toBe('medical-records');
  });
});
