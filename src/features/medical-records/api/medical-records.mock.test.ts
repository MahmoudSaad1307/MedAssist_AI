import { beforeEach, describe, expect, it } from 'vitest';
import { isPatientVisible } from '../models/lab-logic';
import { medicalRecordsMockApi, resetMedicalRecordsMock } from './medical-records.mock';

const patientId = 'patient_demo_001';

describe('medical records stateful mock API', () => {
  beforeEach(() => resetMedicalRecordsMock());

  it('returns a generic safe error for malformed filter input', async () => {
    const invalidFilters = { patient_id: 'patient_demo_001', unexpected: 'synthetic value' };
    await expect(medicalRecordsMockApi.listDocuments(invalidFilters)).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'The supplied medical-records request is invalid.',
    });
  });

  it('lists synthetic documents and preserves changes across calls', async () => {
    const initial = await medicalRecordsMockApi.listDocuments({ patient_id: patientId });
    expect(initial.total).toBeGreaterThan(0);
    const failed = initial.items.find((document) => document.status === 'failed');
    expect(failed).toBeDefined();
    const retried = await medicalRecordsMockApi.retryDocument(failed?.document_id ?? '');
    expect(retried.status).toBe('uploaded');
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect((await medicalRecordsMockApi.getDocument(retried.document_id)).status).toBe('processing');
    await new Promise((resolve) => setTimeout(resolve, 500));
    const after = await medicalRecordsMockApi.getDocument(retried.document_id);
    expect(after.status).toBe('needs_review');
  });

  it('simulates upload progress and stores document metadata for the session', async () => {
    const progress: number[] = [];
    const file = new File(['synthetic report'], 'new-report.pdf', { type: 'application/pdf' });
    const uploaded = await medicalRecordsMockApi.uploadDocument({
      file,
      patient_id: patientId,
      category: 'laboratory',
      on_progress: (value) => progress.push(value),
    });
    expect(progress).toEqual([10, 45, 80, 100]);
    expect(uploaded.file_name).toBe('new-report.pdf');
    expect(uploaded.status).toBe('uploaded');
    const list = await medicalRecordsMockApi.listDocuments({ patient_id: patientId });
    expect(list.items.some((document) => document.document_id === uploaded.document_id)).toBe(true);
  });

  it('supports cancellation and does not persist a cancelled upload', async () => {
    const controller = new AbortController();
    const file = new File(['synthetic report'], 'cancelled.pdf', { type: 'application/pdf' });
    await expect(medicalRecordsMockApi.uploadDocument({
      file,
      patient_id: patientId,
      signal: controller.signal,
      on_progress: (value) => {
        if (value === 10) controller.abort();
      },
    })).rejects.toMatchObject({ name: 'AbortError' });
    const list = await medicalRecordsMockApi.listDocuments({ patient_id: patientId });
    expect(list.items.some((document) => document.file_name === 'cancelled.pdf')).toBe(false);
  });

  it('rejects empty files and mismatched extension/media types', async () => {
    const emptyFile = new File([], 'empty.pdf', { type: 'application/pdf' });
    await expect(medicalRecordsMockApi.uploadDocument({ file: emptyFile, patient_id: patientId }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const mismatched = new File(['content'], 'report.pdf', { type: 'image/png' });
    await expect(medicalRecordsMockApi.uploadDocument({ file: mismatched, patient_id: patientId }))
      .rejects.toMatchObject({ code: 'UNSUPPORTED_FILE_TYPE' });
  });

  it('requires acknowledgement before verifying uncertain or unparseable extraction', async () => {
    await expect(medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_002',
      expected_version: 1,
      decision: 'verify',
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: false,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    const verified = await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_002',
      expected_version: 1,
      decision: 'verify',
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: true,
    });
    expect(verified.review.status).toBe('verified');
    expect(verified.review.acknowledged_uncertain).toBe(true);
  });

  it('allows retry only for failed documents', async () => {
    await expect(medicalRecordsMockApi.retryDocument('mdoc_demo_001'))
      .rejects.toMatchObject({ code: 'ALREADY_REVIEWED' });
    await expect(medicalRecordsMockApi.retryDocument('missing-document'))
      .rejects.toMatchObject({ code: 'DOCUMENT_NOT_FOUND' });
  });

  it('persists a correction as unverified, then allows a separate verification', async () => {
    const corrected = await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: 1,
      decision: 'correct',
      edit: { value_number: 14.2, unit: 'g/dL', low: 12, high: 16 },
      flag_reason: null,
      acknowledge_uncertain: false,
    });
    expect(corrected.review.status).toBe('corrected');
    expect(corrected.review.verified?.value_number).toBe(14.2);
    expect(corrected.extracted.value_number).toBe(13.8);
    expect(corrected.source_excerpt).toContain('13.8');
    const verified = await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: corrected.version,
      decision: 'verify',
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: false,
    });
    expect(verified.review.status).toBe('verified');
    expect(verified.review.verified?.value_number).toBe(14.2);
  });

  it('rejects stale review versions and does not expose flagged values', async () => {
    const first = await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: 1,
      decision: 'verify',
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: false,
    });
    await expect(medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: 1,
      decision: 'flag',
      edit: null,
      flag_reason: 'Synthetic test flag',
      acknowledge_uncertain: false,
    })).rejects.toMatchObject({ code: 'ALREADY_REVIEWED' });
    const flagged = await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: first.version,
      decision: 'flag',
      edit: null,
      flag_reason: 'Synthetic test flag',
      acknowledge_uncertain: false,
    });
    expect(flagged.review.status).toBe('flagged');
    expect(flagged.review.verified).toBeNull();
    expect((await medicalRecordsMockApi.getValidatedObservations(patientId)).items).toHaveLength(0);
  });

  it('returns only verified observations and refuses mixed-unit trends', async () => {
    for (const resultId of ['lab_demo_006', 'lab_demo_007']) {
      await medicalRecordsMockApi.submitReview({
        patient_id: patientId,
        result_id: resultId,
        expected_version: 1,
        decision: 'verify',
        edit: null,
        flag_reason: null,
        acknowledge_uncertain: false,
      });
    }
    const observations = await medicalRecordsMockApi.getValidatedObservations(patientId);
    expect(observations.items).toHaveLength(2);
    const trend = await medicalRecordsMockApi.getTrend(patientId, 'glucose');
    expect(trend.items).toEqual([]);
  });

  it('declines explanation generation when no doctor-validated observations exist', async () => {
    await expect(medicalRecordsMockApi.generateExplanation({
      patient_id: patientId,
      document_id: 'mdoc_demo_001',
      language: 'en',
    })).rejects.toMatchObject({ code: 'NO_SOURCES_FOUND', status: 422 });
  });

  it('keeps explanations as drafts until an explicit approval decision', async () => {
    await medicalRecordsMockApi.submitReview({
      patient_id: patientId,
      result_id: 'lab_demo_001',
      expected_version: 1,
      decision: 'verify',
      edit: null,
      flag_reason: null,
      acknowledge_uncertain: false,
    });
    const draft = await medicalRecordsMockApi.generateExplanation({
      patient_id: patientId,
      document_id: 'mdoc_demo_001',
      language: 'en',
    });
    expect(draft.review_status).toBe('pending');
    expect(isPatientVisible(draft)).toBe(false);
    const approved = await medicalRecordsMockApi.decideExplanation({
      explanation_id: draft.explanation_id,
      decision: 'approve',
      reason: null,
    });
    expect(approved.explanation.review_status).toBe('approved');
    expect(isPatientVisible(approved.explanation)).toBe(true);
  });
});
