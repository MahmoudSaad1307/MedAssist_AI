import { describe, expect, it } from 'vitest';
import { buildLabPageLink, resolveLabPatientId } from './lab-links';

describe('buildLabPageLink', () => {
  it('carries the document and its patient', () => {
    expect(buildLabPageLink('lab-explainer', { documentId: 'mdoc_001', patientId: 'pat_001' })).toBe('/medical-records/lab-explainer?documentId=mdoc_001&patient=pat_001');
  });

  it('leaves out empty values', () => {
    expect(buildLabPageLink('lab-review', {})).toBe('/medical-records/lab-review');
    expect(buildLabPageLink('lab-review', { documentId: '', patientId: null })).toBe('/medical-records/lab-review');
    expect(buildLabPageLink('lab-review', { documentId: 'mdoc_001' })).toBe('/medical-records/lab-review?documentId=mdoc_001');
  });

  it('encodes values that are not URL safe', () => {
    expect(buildLabPageLink('lab-review', { documentId: 'a b&c', patientId: 'p/1' })).toBe('/medical-records/lab-review?documentId=a+b%26c&patient=p%2F1');
  });
});

describe('resolveLabPatientId', () => {
  it('prefers the document patient over the active patient', () => {
    expect(resolveLabPatientId({ documentPatientId: 'pat_doc', resolving: false, activePatientId: 'pat_active' })).toBe('pat_doc');
  });

  it('requests nothing while the document is still loading', () => {
    expect(resolveLabPatientId({ documentPatientId: undefined, resolving: true, activePatientId: 'pat_active' })).toBe('');
  });

  it('falls back to the active patient when there is no document to read', () => {
    expect(resolveLabPatientId({ documentPatientId: undefined, resolving: false, activePatientId: 'pat_active' })).toBe('pat_active');
  });
});
