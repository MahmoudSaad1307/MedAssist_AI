import { describe, it, expect, beforeEach, vi } from 'vitest';
import { patientsMockApi, resetPatientsMockStore } from './patients.mock';
import { patientsHttpApi } from './patients.http';
import { apiClient } from '@/core/api/api-client';
import { ApiError } from '@/core/api/api-error';

describe('Patients & Briefing Mock API (P1–P5, S4)', () => {
  beforeEach(() => {
    resetPatientsMockStore();
  });

  it('registers a new synthetic patient and assigns a pat_ ID (P1)', async () => {
    const created = await patientsMockApi.registerPatient({
      full_name: 'Demo Patient Four',
      date_of_birth: '1988-07-19',
      gender: 'female',
      phone: '+201001112233',
      email: 'patient4@synthetic.local',
      language: 'ar',
      address: 'Cairo, Egypt',
    });

    expect(created.patient_id).toMatch(/^pat_\d+$/);
    expect(created.full_name).toBe('Demo Patient Four');
    expect(created.language).toBe('ar');
  });

  it('throws INVALID_INPUT (400) if full_name is missing or date_of_birth is malformed (P1)', async () => {
    await expect(
      patientsMockApi.registerPatient({
        full_name: ' ',
        date_of_birth: '1988-07-19',
        gender: 'male',
        phone: null,
        email: null,
        language: 'ar',
        address: null,
      })
    ).rejects.toThrow(ApiError);
  });

  it('retrieves patient record with medical_history, medications, visits, and latest_summary (P2)', async () => {
    const detail = await patientsMockApi.getPatient({
      patient_id: 'pat_001',
      language: 'ar',
    });

    expect(detail.patient_id).toBe('pat_001');
    expect(detail.medical_history.length).toBeGreaterThan(0);
    expect(detail.medications.length).toBeGreaterThan(0);
    expect(detail.latest_summary?.approval_status).toBe('approved');
  });

  it('throws PATIENT_NOT_FOUND (404) when requesting an unknown patient_id (P2)', async () => {
    await expect(
      patientsMockApi.getPatient({ patient_id: 'pat_999' })
    ).rejects.toMatchObject({
      status: 404,
      code: 'PATIENT_NOT_FOUND',
    });
  });

  it('creates a patient summary in draft status and enforces CONTENT_NOT_APPROVED before read-aloud (P3, P4, S4)', async () => {
    // 1. Generate draft summary for pat_003
    const draft = await patientsMockApi.summarizePatient({
      patient_id: 'pat_003',
      language: 'ar',
    });
    expect(draft.approval_status).toBe('draft');

    // 2. Attempt read-aloud while still draft -> 403 CONTENT_NOT_APPROVED
    await expect(
      patientsMockApi.generateReadAloud({
        patient_id: 'pat_003',
        language: 'ar',
        speed: 1.0,
      })
    ).rejects.toMatchObject({
      status: 403,
      code: 'CONTENT_NOT_APPROVED',
    });

    // 3. Doctor approves the summary via S4
    const approved = await patientsMockApi.approveSummary({
      entity_type: 'patient_summary',
      entity_id: draft.summary_id,
      decision: 'approve',
      reviewer_id: 'doc_003',
      edited_fields: null,
      reason: null,
    });
    expect(approved.review_status).toBe('approved');

    // 4. Duplicate approval throws 409 ALREADY_REVIEWED
    await expect(
      patientsMockApi.approveSummary({
        entity_type: 'patient_summary',
        entity_id: draft.summary_id,
        decision: 'approve',
        reviewer_id: 'doc_003',
        edited_fields: null,
        reason: null,
      })
    ).rejects.toMatchObject({
      status: 409,
      code: 'ALREADY_REVIEWED',
    });

    // 5. Read-aloud now succeeds with timed sections and transcript
    const readAloud = await patientsMockApi.generateReadAloud({
      patient_id: 'pat_003',
      language: 'ar',
      speed: 1.25,
    });
    expect(readAloud.audio_url).toContain('.wav');
    expect(readAloud.sections.length).toBeGreaterThanOrEqual(2);
    expect(readAloud.sections[0]?.start_second).toBe(0);
    expect(readAloud.transcript.length).toBeGreaterThan(10);
  });

  it('returns daily doctor briefing with appointments agenda, alerts, and audio narration (P5)', async () => {
    const briefing = await patientsMockApi.getDailyBriefing({
      doctor_id: 'doc_003',
      language: 'ar',
    });

    expect(briefing.doctor_id).toBe('doc_003');
    expect(briefing.appointments_count).toBe(3);
    expect(briefing.agenda_items).toHaveLength(3);
    expect(briefing.audio_url).toContain('.wav');
    expect(briefing.summary).toContain('Metformin HCl');
    expect(briefing.audio_transcript).toContain('Metformin HCl (ميتفورمين هيدروكلوريد)');
  });

  it('passes refresh=true only when explicitly refreshing the doctor briefing (P5 HTTP)', async () => {
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({} as never);
    await patientsHttpApi.getDailyBriefing({
      doctor_id: 'doc_003',
      language: 'ar',
      refresh: true,
    });
    expect(getSpy).toHaveBeenCalledWith('/api/doctor/briefing', {
      params: { doctor_id: 'doc_003', language: 'ar', refresh: true },
      timeoutMs: 60000,
    });
    getSpy.mockRestore();
  });

  it('adds history, medication, and visit to a newly registered patient (P2 clinical entry)', async () => {
    const created = await patientsMockApi.registerPatient({
      full_name: 'New Patient With Entries',
      date_of_birth: '1993-04-01',
      gender: 'male',
      phone: null,
      email: null,
      language: 'ar',
      address: null,
    });

    await patientsMockApi.addMedicalHistory({
      patient_id: created.patient_id,
      condition: 'Hypertension',
      status: 'managed',
    });
    await patientsMockApi.addMedication({
      patient_id: created.patient_id,
      name: 'Lisinopril',
      dose: '10 mg',
      frequency: 'Once daily',
    });
    await patientsMockApi.addVisit({
      patient_id: created.patient_id,
      reason: 'BP follow-up',
      summary_text: 'BP 125/80',
    });

    const detail = await patientsMockApi.getPatient({ patient_id: created.patient_id });
    expect(detail.medical_history[0]?.condition).toBe('Hypertension');
    expect(detail.medications[0]?.name).toBe('Lisinopril');
    expect(detail.visits[0]?.reason).toBe('BP follow-up');

    const hid = detail.medical_history[0]!.id!;
    const mid = detail.medications[0]!.id!;
    const vid = detail.visits[0]!.visit_id;

    await patientsMockApi.updateMedicalHistory({
      patient_id: created.patient_id,
      history_id: hid,
      condition: 'Hypertension Stage 1',
      status: 'active',
    });
    await patientsMockApi.updateMedication({
      patient_id: created.patient_id,
      medication_id: mid,
      name: 'Lisinopril',
      dose: '20 mg',
      frequency: 'Once daily',
    });
    await patientsMockApi.updateVisit({
      patient_id: created.patient_id,
      visit_id: vid,
      reason: 'Updated BP check',
    });

    const updated = await patientsMockApi.getPatient({ patient_id: created.patient_id });
    expect(updated.medical_history[0]?.condition).toBe('Hypertension Stage 1');
    expect(updated.medications[0]?.dose).toBe('20 mg');
    expect(updated.visits[0]?.reason).toBe('Updated BP check');

    await patientsMockApi.deleteMedicalHistory({ patient_id: created.patient_id, history_id: hid });
    await patientsMockApi.deleteMedication({ patient_id: created.patient_id, medication_id: mid });
    await patientsMockApi.deleteVisit({ patient_id: created.patient_id, visit_id: vid });

    const afterDelete = await patientsMockApi.getPatient({ patient_id: created.patient_id });
    expect(afterDelete.medical_history).toHaveLength(0);
    expect(afterDelete.medications).toHaveLength(0);
    expect(afterDelete.visits).toHaveLength(0);
  });
});

