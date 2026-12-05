import { afterEach, describe, expect, it } from 'vitest';
import { useMockSettingsStore } from '@/core/api/mock-settings.store';
import { medicalRecordsApi } from './medical-records.service';
import { resetMedicalRecordsMock } from './medical-records.mock';

afterEach(() => {
  useMockSettingsStore.setState({ latencyMs: 0, forcedErrorCode: null, endpointModes: {} });
  resetMedicalRecordsMock();
});

describe('medical records service mock routing', () => {
  it('routes through executeApiCall and honors Dev Panel latency/error simulation', async () => {
    useMockSettingsStore.setState({ latencyMs: 0, forcedErrorCode: 'INVALID_INPUT', endpointModes: {} });
    await expect(medicalRecordsApi.listDocuments({ patient_id: 'patient_demo_001' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
  });

  it('does not expose health values in generated API errors', async () => {
    await expect(medicalRecordsApi.getDocument('missing-document'))
      .rejects.toMatchObject({
        code: 'DOCUMENT_NOT_FOUND',
        message: 'The requested document was not found.',
      });
  });
});
