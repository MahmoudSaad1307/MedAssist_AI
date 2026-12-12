import { describe, expect, it } from 'vitest';
import { mapGatewayDocument } from './medical-records.gateway';

const base = {
  document_id: 'docm_abc123',
  patient_id: 'pat_001',
  file_name: 'report.pdf',
  file_size_bytes: 52_000,
  category: 'laboratory',
  status: 'needs-review',
  uploaded_at: '2026-11-06T10:00:00',
  page_count: 1,
  error_message: null,
  // Storage fields the gateway returns and the UI must never receive.
  object_path: 'private/path/report.pdf',
  storage_url: 'https://example.invalid/report.pdf',
};

describe('mapGatewayDocument: category suggestion', () => {
  it('maps the three flat gateway fields into one suggestion', () => {
    const mapped = mapGatewayDocument({ ...base, suggested_category: 'imaging', suggestion_source: 'rule', suggestion_confidence: 0.85 });
    expect(mapped.category).toBe('laboratory');
    expect(mapped.suggestion).toEqual({ category: 'imaging', source: 'rule', confidence: 0.85 });
  });

  it('translates the hyphenated gateway category and keeps an AI source', () => {
    const mapped = mapGatewayDocument({ ...base, suggested_category: 'clinical-history', suggestion_source: 'ai', suggestion_confidence: 0.6 });
    expect(mapped.suggestion).toEqual({ category: 'clinical_history', source: 'ai', confidence: 0.6 });
  });

  it('leaves the document exactly as before when there is no suggestion', () => {
    for (const empty of [{}, { suggested_category: null, suggestion_source: null, suggestion_confidence: null }]) {
      const mapped = mapGatewayDocument({ ...base, ...empty });
      expect('suggestion' in mapped).toBe(false);
    }
  });

  it.each([
    ['an unknown category', { suggested_category: 'radiology', suggestion_source: 'rule', suggestion_confidence: 0.8 }],
    ['an unknown source', { suggested_category: 'imaging', suggestion_source: 'user', suggestion_confidence: 0.8 }],
    ['a confidence above 1', { suggested_category: 'imaging', suggestion_source: 'rule', suggestion_confidence: 1.5 }],
    ['a missing confidence', { suggested_category: 'imaging', suggestion_source: 'rule', suggestion_confidence: null }],
  ])('drops %s without making the whole document unreadable', (_label, fields) => {
    const mapped = mapGatewayDocument({ ...base, ...fields });
    expect(mapped.document_id).toBe('docm_abc123');
    expect('suggestion' in mapped).toBe(false);
  });

  it('never passes storage fields to the UI', () => {
    const mapped = mapGatewayDocument({ ...base, suggested_category: 'imaging', suggestion_source: 'rule', suggestion_confidence: 0.8 });
    expect(JSON.stringify(mapped)).not.toContain('private/path');
    expect(JSON.stringify(mapped)).not.toContain('example.invalid');
  });
});
