import { describe, it, expect } from 'vitest';
import { educationMockApi } from './education.mock';

describe('Education Mock API (N7–N10, S4)', () => {
  it('filters content by audience: patients receive ONLY approved items (N7 rule)', async () => {
    const patientList = await educationMockApi.listContent({
      audience: 'patient',
      topic: null,
      language: null,
    });

    expect(patientList.items.length).toBeGreaterThan(0);
    // Every item visible to a patient must be approved
    expect(patientList.items.every((item) => item.review_status === 'approved')).toBe(true);

    const doctorList = await educationMockApi.listContent({
      audience: 'doctor',
      topic: null,
      language: null,
    });

    // Doctors see all items, including pending/rejected
    const statuses = doctorList.items.map((i) => i.review_status);
    expect(statuses).toContain('pending');
  });

  it('blocks patient access to unapproved content with CONTENT_NOT_APPROVED (N8 rule)', async () => {
    // edu_0003 is pending
    await expect(
      educationMockApi.getContent({
        content_id: 'edu_0003',
        audience: 'patient',
      })
    ).rejects.toMatchObject({
      code: 'CONTENT_NOT_APPROVED',
      status: 403,
    });

    // Doctors can access pending content
    const doctorContent = await educationMockApi.getContent({
      content_id: 'edu_0003',
      audience: 'doctor',
    });
    expect(doctorContent.content_id).toBe('edu_0003');
    expect(doctorContent.review_status).toBe('pending');
  });

  it('rejects generation with NO_SOURCES_FOUND if topic is not grounded in KB (N9 rule)', async () => {
    await expect(
      educationMockApi.generateContent({
        topic: 'unknown_rare_syndrome_xyz',
        languages: ['en'],
        requested_by: 'doc_003',
      })
    ).rejects.toMatchObject({
      code: 'NO_SOURCES_FOUND',
      status: 422,
    });
  });

  it('approves or edits content through the S4 approval service (S4)', async () => {
    // List pending items
    const pendingList = await educationMockApi.listPendingReview({
      language: null,
      limit: 10,
    });

    if (pendingList.items.length > 0) {
      const itemToApprove = pendingList.items[0];
      expect(itemToApprove).toBeDefined();
      if (!itemToApprove) return;

      const res = await educationMockApi.approveContent({
        entity_type: 'education_content',
        entity_id: itemToApprove.content_id,
        decision: 'approve',
        reviewer_id: 'doc_003',
        edited_fields: null,
        reason: null,
      });

      expect(res.review_status).toBe('approved');
      expect(res.reviewed_by).toBe('doc_003');
    }
  });
});
