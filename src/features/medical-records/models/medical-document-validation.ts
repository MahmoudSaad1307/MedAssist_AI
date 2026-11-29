const MAX_BYTES = 15 * 1024 * 1024;
const MIME_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export type MedicalDocumentValidationError = 'empty' | 'size' | 'extension' | 'mime';

export function validateMedicalDocument(file: File): MedicalDocumentValidationError | null {
  if (file.size <= 0) return 'empty';
  if (file.size > MAX_BYTES) return 'size';
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const expectedMime = MIME_BY_EXTENSION[extension];
  if (!expectedMime) return 'extension';
  if (file.type !== expectedMime) return 'mime';
  return null;
}
