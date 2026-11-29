import type {
  LabExtraction,
  LabExtractionEdit,
  LabRangeStatus,
  LabReferenceRange,
  Explanation,
  ValidatedObservation,
  VerifyOptions,
} from './medical-records';

export const LOW_CONFIDENCE_THRESHOLD = 0.8;

export function getRangeStatus(value: number, range: LabReferenceRange): LabRangeStatus {
  if (!Number.isFinite(value)) return 'unknown';
  if (
    (range.low !== null && !Number.isFinite(range.low)) ||
    (range.high !== null && !Number.isFinite(range.high)) ||
    (range.low !== null && range.high !== null && range.low > range.high)
  ) {
    return 'unknown';
  }
  if (range.low === null && range.high === null) return 'unknown';
  if (range.low !== null && value < range.low) return 'below_range';
  if (range.high !== null && value > range.high) return 'above_range';
  return 'within_range';
}

export function canVerify(
  extraction: LabExtraction,
  options: VerifyOptions
): boolean {
  if (extraction.review.status === 'flagged' || extraction.review.status === 'verified') return false;
  const needsAcknowledgement =
    extraction.is_uncertain ||
    extraction.extracted.value_number === null ||
    extraction.confidence === null ||
    extraction.confidence < LOW_CONFIDENCE_THRESHOLD;
  return !needsAcknowledgement || options.acknowledgeUncertain;
}

export function applyEdit(
  extraction: LabExtraction,
  edit: LabExtractionEdit
): LabExtraction {
  return {
    ...extraction,
    // The OCR result and source evidence are deliberately preserved byte-for-byte.
    extracted: { ...extraction.extracted },
    reference_range: { ...extraction.reference_range },
    source_excerpt: extraction.source_excerpt,
    source_page: extraction.source_page,
    review: {
      ...extraction.review,
      status: 'corrected',
      verified: { ...edit },
      flag_reason: null,
      acknowledged_uncertain: false,
      reviewed_by: null,
      reviewed_at: null,
    },
    version: extraction.version + 1,
  };
}

export function isEligibleForExplanation(extraction: LabExtraction): boolean {
  const needsAcknowledgement =
    extraction.is_uncertain ||
    extraction.extracted.value_number === null ||
    extraction.confidence === null ||
    extraction.confidence < LOW_CONFIDENCE_THRESHOLD;
  return (
    extraction.review.status === 'verified' &&
    extraction.review.reviewed_by !== null &&
    extraction.review.reviewed_at !== null &&
    (!needsAcknowledgement || extraction.review.acknowledged_uncertain) &&
    extraction.review.verified !== null &&
    extraction.review.verified.value_number !== null &&
    Number.isFinite(extraction.review.verified.value_number) &&
    extraction.canonical_test_key !== null &&
    Boolean(extraction.review.verified.unit?.trim())
  );
}

export function selectValidatedObservations(
  extractions: readonly LabExtraction[]
): ValidatedObservation[] {
  return extractions.flatMap((extraction) => {
    if (!isEligibleForExplanation(extraction)) return [];
    const verified = extraction.review.verified;
    if (!verified || verified.value_number === null || extraction.report_date === null) return [];
    const observedOn = extraction.report_date;
    const unit = verified.unit?.trim();
    if (!unit) return [];
    return [{
      observation_id: `obs_${extraction.result_id}`,
      patient_id: extraction.patient_id,
      document_id: extraction.document_id,
      result_id: extraction.result_id,
      canonical_test_key: extraction.canonical_test_key ?? '',
      test_name: extraction.test_name,
      value_number: verified.value_number,
      unit,
      low: verified.low,
      high: verified.high,
      observed_on: observedOn,
      range_status: getRangeStatus(verified.value_number, {
        low: verified.low,
        high: verified.high,
        text: extraction.reference_range.text,
      }),
    }];
  });
}

export function canChartAsOneSeries(observations: readonly ValidatedObservation[]): boolean {
  if (observations.length === 0) return false;
  const first = observations[0];
  if (!first) return false;
  const unit = first.unit.trim().toLowerCase();
  if (!unit) return false;
  return observations.every(
    (observation) =>
      observation.patient_id === first.patient_id &&
      observation.canonical_test_key === first.canonical_test_key &&
      observation.unit.trim().toLowerCase() === unit &&
      unit.length > 0
  );
}

export function isPatientVisible(explanation: Explanation): boolean {
  return explanation.review_status === 'approved';
}

/** Parse a locale-neutral clinical decimal without accepting partial numeric strings. */
export function parseClinicalNumber(input: string): number | null {
  const normalized = input.trim().replace(/,/g, '.');
  if (!normalized || !/^(?:\d+\.?\d*|\.\d+)$/.test(normalized)) return null;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : null;
}

/** Conservative generic plausibility guard; test-specific clinical limits remain a server concern. */
export function isPlausibleClinicalValue(value: number, unit: string): boolean {
  if (!Number.isFinite(value) || value < 0 || value > 1_000_000_000) return false;
  const normalizedUnit = unit.trim().toLowerCase();
  if (!normalizedUnit) return false;
  if (normalizedUnit === '%' || normalizedUnit === 'percent' || normalizedUnit === 'percentage') return value <= 100;
  return true;
}

export function requiresUncertaintyAcknowledgement(extraction: LabExtraction): boolean {
  return extraction.is_uncertain ||
    extraction.extracted.value_number === null ||
    extraction.confidence === null ||
    extraction.confidence < LOW_CONFIDENCE_THRESHOLD;
}

export function isReviewConflict(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { status?: unknown; code?: unknown };
  return candidate.status === 409 || candidate.code === 'ALREADY_REVIEWED';
}

export function buildLabExtractionEdit(
  valueText: string,
  unit: string,
  lowText: string,
  highText: string
): LabExtractionEdit | null {
  const valueNumber = parseClinicalNumber(valueText);
  const low = lowText.trim() ? parseClinicalNumber(lowText) : null;
  const high = highText.trim() ? parseClinicalNumber(highText) : null;
  if (valueNumber === null || !isPlausibleClinicalValue(valueNumber, unit)) return null;
  if (lowText.trim() && low === null) return null;
  if (highText.trim() && high === null) return null;
  if (low !== null && high !== null && low > high) return null;
  return { value_number: valueNumber, unit: unit.trim(), low, high };
}

export function correctionDiffersFromExtraction(
  extraction: LabExtraction,
  edit: LabExtractionEdit
): boolean {
  return edit.value_number !== extraction.extracted.value_number ||
    edit.unit !== (extraction.extracted.unit ?? '') ||
    edit.low !== extraction.reference_range.low ||
    edit.high !== extraction.reference_range.high;
}

export function isValidReferenceRange(range: LabReferenceRange): boolean {
  return (range.low === null || Number.isFinite(range.low)) &&
    (range.high === null || Number.isFinite(range.high)) &&
    !(range.low !== null && range.high !== null && range.low > range.high);
}

export interface LabReviewDraft {
  value: string;
  unit: string;
  low: string;
  high: string;
}

export function hasReviewDraftChanged(extraction: LabExtraction, draft: LabReviewDraft): boolean {
  return draft.value.trim() !== (extraction.review.verified?.value_number?.toString() ?? extraction.extracted.value_text) ||
    draft.unit.trim() !== (extraction.review.verified?.unit ?? extraction.extracted.unit ?? '') ||
    draft.low.trim() !== (extraction.review.verified?.low?.toString() ?? extraction.reference_range.low?.toString() ?? '') ||
    draft.high.trim() !== (extraction.review.verified?.high?.toString() ?? extraction.reference_range.high?.toString() ?? '');
}

export function getEffectiveReviewStatus(
  extraction: LabExtraction,
  hasUnsavedChanges: boolean
): LabExtraction['review']['status'] {
  return extraction.review.status === 'verified' && hasUnsavedChanges ? 'corrected' : extraction.review.status;
}

export function canVerifyCurrentDraft(
  extraction: LabExtraction,
  options: { acknowledgeUncertain: boolean; hasUnsavedChanges: boolean; editIsValid: boolean }
): boolean {
  return canVerify(extraction, { acknowledgeUncertain: options.acknowledgeUncertain }) &&
    !options.hasUnsavedChanges &&
    (options.editIsValid || extraction.extracted.value_number === null);
}
