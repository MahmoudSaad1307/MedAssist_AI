import { describe, expect, it } from 'vitest';
import { validateMedicalDocument } from './medical-document-validation';

describe('validateMedicalDocument', () => {
  it('accepts supported PDF and image files', () => {
    expect(validateMedicalDocument(new File(['content'], 'report.pdf', { type: 'application/pdf' }))).toBeNull();
    expect(validateMedicalDocument(new File(['content'], 'scan.png', { type: 'image/png' }))).toBeNull();
  });

  it('rejects empty files, oversized files, unsupported extensions and mismatched MIME types', () => {
    expect(validateMedicalDocument(new File([], 'empty.pdf', { type: 'application/pdf' }))).toBe('empty');
    expect(validateMedicalDocument(new File([new Uint8Array(15 * 1024 * 1024 + 1)], 'large.pdf', { type: 'application/pdf' }))).toBe('size');
    expect(validateMedicalDocument(new File(['content'], 'notes.txt', { type: 'text/plain' }))).toBe('extension');
    expect(validateMedicalDocument(new File(['content'], 'report.pdf', { type: 'image/png' }))).toBe('mime');
  });
});
