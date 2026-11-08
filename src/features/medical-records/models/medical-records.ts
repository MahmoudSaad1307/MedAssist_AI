export type MedicalDocumentCategory =
  | 'laboratory'
  | 'imaging'
  | 'medication'
  | 'clinical-history';

export type MedicalDocumentStatus =
  | 'uploaded'
  | 'processing'
  | 'needs-review'
  | 'validated'
  | 'failed';

export interface MedicalDocument {
  documentId: string;
  fileName: string;
  category: MedicalDocumentCategory;
  uploadedAt: string;
  status: MedicalDocumentStatus;
  fileSizeBytes: number;
  mimeType: string;
}

export type LabResultReviewStatus = 'pending-review' | 'validated' | 'flagged';
export type LabRangeStatus = 'below-range' | 'within-range' | 'above-range';

export interface ReferenceRange {
  low: number;
  high: number;
}

export interface ExtractedLabResult {
  resultId: string;
  documentId: string;
  testName: string;
  extractedValue: number;
  verifiedValue?: number;
  unit: string;
  referenceRange: ReferenceRange;
  sourceExcerpt: string;
  sourcePage: number;
  observedAt: string;
  reviewStatus: LabResultReviewStatus;
}

export interface LabTrendPoint {
  date: string;
  value: number;
}

export interface LabTrend {
  testName: string;
  unit: string;
  referenceRange: ReferenceRange;
  points: LabTrendPoint[];
  sourceLabel: string;
}

export const DOCUMENT_CATEGORY_LABELS: Record<MedicalDocumentCategory, string> = {
  laboratory: 'Laboratory',
  imaging: 'Imaging',
  medication: 'Medication',
  'clinical-history': 'Clinical history',
};

export const DOCUMENT_STATUS_LABELS: Record<MedicalDocumentStatus, string> = {
  uploaded: 'Uploaded',
  processing: 'Processing',
  'needs-review': 'Needs review',
  validated: 'Validated',
  failed: 'Failed',
};

export function getLabRangeStatus(
  value: number,
  range: ReferenceRange
): LabRangeStatus {
  if (value < range.low) return 'below-range';
  if (value > range.high) return 'above-range';
  return 'within-range';
}

export function getLabRangeStatusLabel(status: LabRangeStatus): string {
  switch (status) {
    case 'below-range':
      return 'Below reference range';
    case 'above-range':
      return 'Above reference range';
    case 'within-range':
      return 'Within reference range';
  }
}
