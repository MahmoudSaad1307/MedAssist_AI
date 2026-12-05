import { describe, expect, it } from 'vitest';
import {
  applyEdit,
  buildLabExtractionEdit,
  canVerifyCurrentDraft,
  correctionDiffersFromExtraction,
  getEffectiveReviewStatus,
  hasReviewDraftChanged,
  isValidReferenceRange,
  canChartAsOneSeries,
  canVerify,
  getRangeStatus,
  isEligibleForExplanation,
  isPatientVisible,
  isPlausibleClinicalValue,
  parseClinicalNumber,
  requiresUncertaintyAcknowledgement,
  selectValidatedObservations,
} from './lab-logic';
import type { Explanation, LabExtraction, ValidatedObservation } from './medical-records';
import { INITIAL_LAB_EXTRACTIONS } from '../mocks/medical-records.data';

const extraction = (index = 0): LabExtraction => structuredClone(INITIAL_LAB_EXTRACTIONS[index] as LabExtraction);

const verified = (item: LabExtraction): LabExtraction => ({
  ...item,
  review: {
    ...item.review,
    status: 'verified',
    verified: {
      value_number: item.extracted.value_number,
      unit: item.extracted.unit,
      low: item.reference_range.low,
      high: item.reference_range.high,
    },
    reviewed_by: 'doctor_demo_001',
    reviewed_at: '2026-11-06T10:00:00+02:00',
  },
});

const explanation = (reviewStatus: Explanation['review_status']): Explanation => ({
  explanation_id: 'explanation_demo_001',
  patient_id: 'patient_demo_001',
  document_id: 'mdoc_demo_001',
  language: 'en',
  text: 'Synthetic draft',
  sources: [],
  review_status: reviewStatus,
  reviewed_by: null,
  reviewed_at: null,
});

const observation = (overrides: Partial<ValidatedObservation> = {}): ValidatedObservation => ({
  observation_id: 'obs_1',
  patient_id: 'patient_demo_001',
  document_id: 'mdoc_demo_001',
  result_id: 'lab_demo_001',
  canonical_test_key: 'glucose',
  test_name: 'Glucose',
  value_number: 95,
  unit: 'mg/dL',
  low: 70,
  high: 99,
  observed_on: '2026-11-06',
  range_status: 'within_range',
  ...overrides,
});

describe('lab-logic', () => {
  it('parses clinical decimals strictly and applies conservative unit-aware plausibility checks', () => {
    expect(parseClinicalNumber('13.8')).toBe(13.8);
    expect(parseClinicalNumber('13,8')).toBe(13.8);
    expect(parseClinicalNumber('13.8 mg/dL')).toBeNull();
    expect(parseClinicalNumber('-1')).toBeNull();
    expect(parseClinicalNumber('-5000')).toBeNull();
    expect(parseClinicalNumber('abc')).toBeNull();
    expect(parseClinicalNumber('1e9')).toBeNull();
    expect(parseClinicalNumber('5,5')).toBe(5.5);
    expect(isPlausibleClinicalValue(99, '%')).toBe(true);
    expect(isPlausibleClinicalValue(101, '%')).toBe(false);
    expect(buildLabExtractionEdit('101', '%', '', '')).toBeNull();
    expect(buildLabExtractionEdit('5,5', 'mmol/L', '', '')?.value_number).toBe(5.5);
    expect(isPlausibleClinicalValue(-0.1, 'mg/dL')).toBe(false);
    expect(isPlausibleClinicalValue(1, '')).toBe(false);
    expect(requiresUncertaintyAcknowledgement(extraction(1))).toBe(true);
    expect(requiresUncertaintyAcknowledgement(extraction(0))).toBe(false);
  });

  it('invalidates a verified status as soon as the review draft changes', () => {
    const verified = { ...extraction(0), review: { ...extraction(0).review, status: 'verified' as const, verified: { value_number: 13.8, unit: 'g/dL', low: 12, high: 16 } } };
    const unchanged = { value: '13.8', unit: 'g/dL', low: '12', high: '16' };
    const changed = { ...unchanged, value: '14.2' };
    expect(hasReviewDraftChanged(verified, unchanged)).toBe(false);
    expect(getEffectiveReviewStatus(verified, false)).toBe('verified');
    expect(hasReviewDraftChanged(verified, changed)).toBe(true);
    expect(getEffectiveReviewStatus(verified, true)).toBe('corrected');
    expect(canVerifyCurrentDraft(verified, { acknowledgeUncertain: false, hasUnsavedChanges: true, editIsValid: true })).toBe(false);
  });

  it('builds only plausible numeric corrections and validates reference-range shapes', () => {
    const edit = buildLabExtractionEdit('14.2', 'g/dL', '12', '16');
    expect(edit).toEqual({ value_number: 14.2, unit: 'g/dL', low: 12, high: 16 });
    expect(buildLabExtractionEdit('-1', 'g/dL', '12', '16')).toBeNull();
    expect(buildLabExtractionEdit('14.2', '', '12', '16')).toBeNull();
    expect(buildLabExtractionEdit('14.2', 'g/dL', '16', '12')).toBeNull();
    expect(isValidReferenceRange({ low: null, high: 4, text: null })).toBe(true);
    expect(isValidReferenceRange({ low: 5, high: 2, text: null })).toBe(false);
    expect(correctionDiffersFromExtraction(extraction(0), edit!)).toBe(true);
  });

  it('treats range boundaries as inclusive', () => {
    expect(getRangeStatus(12, { low: 12, high: 16, text: null })).toBe('within_range');
    expect(getRangeStatus(16, { low: 12, high: 16, text: null })).toBe('within_range');
    expect(getRangeStatus(11.9, { low: 12, high: 16, text: null })).toBe('below_range');
    expect(getRangeStatus(16.1, { low: 12, high: 16, text: null })).toBe('above_range');
  });

  it('handles NaN, missing ranges, one-sided ranges, and inverted ranges', () => {
    expect(getRangeStatus(Number.NaN, { low: 1, high: 2, text: null })).toBe('unknown');
    expect(getRangeStatus(4, { low: null, high: null, text: null })).toBe('unknown');
    expect(getRangeStatus(3, { low: null, high: 4, text: null })).toBe('within_range');
    expect(getRangeStatus(5, { low: null, high: 4, text: null })).toBe('above_range');
    expect(getRangeStatus(3, { low: 4, high: null, text: null })).toBe('below_range');
    expect(getRangeStatus(3, { low: 5, high: 2, text: null })).toBe('unknown');
  });

  it('requires explicit acknowledgement for uncertain, low-confidence, and unparseable results', () => {
    expect(canVerify(extraction(0), { acknowledgeUncertain: false })).toBe(true);
    expect(canVerify(extraction(1), { acknowledgeUncertain: false })).toBe(false);
    expect(canVerify(extraction(1), { acknowledgeUncertain: true })).toBe(true);
    expect(canVerify(extraction(3), { acknowledgeUncertain: false })).toBe(false);
    expect(canVerify(extraction(3), { acknowledgeUncertain: true })).toBe(true);
    expect(canVerify(extraction(5), { acknowledgeUncertain: false })).toBe(false);
    expect(canVerify(extraction(5), { acknowledgeUncertain: true })).toBe(true);
    const missingConfidence = { ...extraction(0), confidence: null };
    expect(canVerify(missingConfidence, { acknowledgeUncertain: false })).toBe(false);
    expect(canVerify({ ...extraction(0), review: { ...extraction(0).review, status: 'flagged' } }, {
      acknowledgeUncertain: true,
    })).toBe(false);
  });

  it('invalidates verification after an edit and preserves original extraction evidence', () => {
    const source = verified(extraction(0));
    const originalEvidence = structuredClone({
      extracted: source.extracted,
      reference_range: source.reference_range,
      source_excerpt: source.source_excerpt,
      source_page: source.source_page,
    });
    const edited = applyEdit(source, {
      value_number: 14.1,
      unit: 'g/dL',
      low: 12,
      high: 16,
    });

    expect(edited.review.status).toBe('corrected');
    expect(edited.review.verified?.value_number).toBe(14.1);
    expect(edited.review.reviewed_by).toBeNull();
    expect(edited.review.reviewed_at).toBeNull();
    expect(edited.version).toBe(source.version + 1);
    expect({
      extracted: edited.extracted,
      reference_range: edited.reference_range,
      source_excerpt: edited.source_excerpt,
      source_page: edited.source_page,
    }).toEqual(originalEvidence);
    edited.extracted.value_text = 'mutated-copy-only';
    expect(source.extracted.value_text).toBe('13.8');
    expect(isEligibleForExplanation(edited)).toBe(false);
  });

  it('does not treat an uncertain result as eligible when its acknowledgement is absent', () => {
    const uncertain = verified(extraction(1));
    const unacknowledged = {
      ...uncertain,
      review: { ...uncertain.review, acknowledged_uncertain: false },
    };
    expect(isEligibleForExplanation(unacknowledged)).toBe(false);
    expect(isEligibleForExplanation({
      ...uncertain,
      review: { ...uncertain.review, acknowledged_uncertain: true },
    })).toBe(true);
  });

  it('selects only verified observations, never pending, corrected, or flagged values', () => {
    const approved = verified(extraction(0));
    const corrected = {
      ...extraction(2),
      review: {
        ...extraction(2).review,
        status: 'corrected' as const,
        verified: { value_number: 248, unit: '10^9/L', low: 150, high: 400 },
      },
    };
    const flagged = {
      ...verified(extraction(1)),
      review: { ...verified(extraction(1)).review, status: 'flagged' as const },
    };
    const observed = selectValidatedObservations([approved, corrected, flagged]);
    expect(observed).toHaveLength(1);
    expect(observed[0]?.result_id).toBe(approved.result_id);
  });


  it('uses the report date rather than the doctor review date for historical observations', () => {
    const first = verified({ ...extraction(0), report_date: '2026-10-01' });
    const second = verified({
      ...extraction(0),
      result_id: 'lab_demo_historical_002',
      document_id: 'mdoc_demo_historical_002',
      report_date: '2026-11-01',
    });
    const sameReviewDate = (item: LabExtraction): LabExtraction => ({
      ...item,
      review: { ...item.review, reviewed_at: '2026-11-19T09:00:00+02:00' },
    });
    const observations = selectValidatedObservations([sameReviewDate(first), sameReviewDate(second)]);
    expect(observations.map((item) => item.observed_on)).toEqual(['2026-10-01', '2026-11-01']);
  });

  it('excludes validated results when the report date is unknown', () => {
    expect(selectValidatedObservations([verified({ ...extraction(0), report_date: null })])).toEqual([]);
  });

  it('does not combine mixed units or different patients into one trend', () => {
    expect(canChartAsOneSeries([observation(), observation({ observation_id: 'obs_2' })])).toBe(true);
    expect(canChartAsOneSeries([
      observation(),
      observation({ observation_id: 'obs_2', unit: 'mmol/L' }),
    ])).toBe(false);
    expect(canChartAsOneSeries([
      observation(),
      observation({ observation_id: 'obs_2', patient_id: 'patient_demo_002' }),
    ])).toBe(false);
    expect(canChartAsOneSeries([])).toBe(false);
  });

  it('makes only approved explanations patient-visible', () => {
    expect(isPatientVisible(explanation('pending'))).toBe(false);
    expect(isPatientVisible(explanation('rejected'))).toBe(false);
    expect(isPatientVisible(explanation('approved'))).toBe(true);
  });
});
