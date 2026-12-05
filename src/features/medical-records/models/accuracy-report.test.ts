import { describe, expect, it } from 'vitest';
import { compareDatasets, type AccuracyDataset } from '../../../../scripts/accuracy-report-logic';

const truth: AccuracyDataset = {
  report_id: 'synthetic_accuracy_test',
  tests: [
    { test_name: 'Hemoglobin', canonical_test_key: 'hemoglobin', value_text: '13.8', value_number: 13.8, unit: 'g/dL', reference_range: { low: 12, high: 16, text: '12-16' }, source_page: 1, source_excerpt: 'Synthetic Hb' },
    { test_name: 'Platelets', canonical_test_key: 'platelets', value_text: '248', value_number: 248, unit: '10^9/L', reference_range: { low: 150, high: 400, text: '150-400' }, source_page: 1, source_excerpt: 'Synthetic platelets' },
  ],
};

describe('accuracy report comparison', () => {
  it('detects wrong values, wrong units and a missing test', () => {
    const extracted: AccuracyDataset = {
      report_id: truth.report_id,
      tests: [{
        ...truth.tests[0]!, value_text: '18.3', value_number: 18.3, unit: 'g/L',
      }],
    };
    const comparison = compareDatasets(extracted, truth);
    expect(comparison.mismatches).toEqual(expect.arrayContaining([
      expect.objectContaining({ test_name: 'Hemoglobin', field: 'value_text' }),
      expect.objectContaining({ test_name: 'Hemoglobin', field: 'value_number' }),
      expect.objectContaining({ test_name: 'Hemoglobin', field: 'unit' }),
      expect.objectContaining({ test_name: 'Platelets', field: 'test_name', extracted: '[missing test]' }),
    ]));
    expect(comparison.missing_tests).toEqual(['Platelets']);
  });
});
