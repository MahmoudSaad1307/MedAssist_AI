import { describe, expect, it } from 'vitest';
import { medicalRecordsHttpApi } from './medical-records.http';

describe('medical records HTTP adapter', () => {
  it('stays unreachable until the contract owner assigns approved routes', async () => {
    await expect(medicalRecordsHttpApi.listDocuments({ patient_id: 'patient_demo_001' }))
      .rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
    await expect(medicalRecordsHttpApi.getDocument('mdoc_demo_001'))
      .rejects.toMatchObject({ code: 'AI_UNAVAILABLE', status: 503 });
  });
});
