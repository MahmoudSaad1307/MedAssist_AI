export interface AccuracyResult {
  test_name: string;
  canonical_test_key?: string | null;
  value_text: string;
  value_number: number | null;
  unit: string | null;
  reference_range: { low: number | null; high: number | null; text?: string | null };
  source_page: number;
  source_excerpt?: string;
}

export interface AccuracyDataset {
  report_id: string;
  tests: AccuracyResult[];
}

export type AccuracyField =
  | 'test_name'
  | 'canonical_test_key'
  | 'value_text'
  | 'value_number'
  | 'unit'
  | 'reference_range.low'
  | 'reference_range.high'
  | 'reference_range.text'
  | 'source_page'
  | 'source_excerpt';

export interface AccuracyMismatch {
  test_name: string;
  field: AccuracyField;
  expected: string;
  extracted: string;
}

export interface AccuracyComparison {
  report_id: string;
  ground_truth_count: number;
  extracted_count: number;
  exact_matches: number;
  match_rate: number;
  field_mismatches: Array<{ field: AccuracyField; mismatches: number; accuracy: number }>;
  mismatches: AccuracyMismatch[];
  missing_tests: string[];
  extra_tests: string[];
}

export const ACCURACY_FIELDS: readonly AccuracyField[] = [
  'test_name', 'canonical_test_key', 'value_text', 'value_number', 'unit',
  'reference_range.low', 'reference_range.high', 'reference_range.text',
  'source_page', 'source_excerpt',
];

function keyOf(result: AccuracyResult): string {
  return result.canonical_test_key?.trim().toLowerCase() || result.test_name.trim().toLowerCase();
}

function valueAt(result: AccuracyResult, field: AccuracyField): unknown {
  switch (field) {
    case 'reference_range.low': return result.reference_range.low;
    case 'reference_range.high': return result.reference_range.high;
    case 'reference_range.text': return result.reference_range.text ?? null;
    case 'canonical_test_key': return result.canonical_test_key ?? null;
    case 'source_excerpt': return result.source_excerpt ?? null;
    default: return result[field];
  }
}

function display(value: unknown): string {
  return value === null || value === undefined ? 'null' : String(value);
}

export function compareDatasets(extracted: AccuracyDataset, truth: AccuracyDataset): AccuracyComparison {
  const extractedByKey = new Map<string, AccuracyResult[]>();
  const truthByKey = new Map<string, AccuracyResult[]>();
  for (const result of extracted.tests) extractedByKey.set(keyOf(result), [...(extractedByKey.get(keyOf(result)) ?? []), result]);
  for (const result of truth.tests) truthByKey.set(keyOf(result), [...(truthByKey.get(keyOf(result)) ?? []), result]);

  const mismatches: AccuracyMismatch[] = [];
  const missingTests: string[] = [];
  const extraTests: string[] = [];
  let exactMatches = 0;
  for (const [key, expectedResults] of truthByKey) {
    const actualResults = extractedByKey.get(key) ?? [];
    expectedResults.forEach((expected, index) => {
      const actual = actualResults[index];
      if (!actual) missingTests.push(expected.test_name);
      let exact = actual !== undefined;
      for (const field of ACCURACY_FIELDS) {
        const expectedValue = valueAt(expected, field);
        const actualValue = actual ? valueAt(actual, field) : undefined;
        if (actualValue !== expectedValue) {
          mismatches.push({
            test_name: expected.test_name,
            field,
            expected: display(expectedValue),
            extracted: actual ? display(actualValue) : '[missing test]',
          });
          exact = false;
        }
      }
      if (exact) exactMatches += 1;
    });
  }
  for (const [key, actualResults] of extractedByKey) {
    const expectedCount = truthByKey.get(key)?.length ?? 0;
    for (const extra of actualResults.slice(expectedCount)) extraTests.push(extra.test_name);
  }

  const denominator = truth.tests.length;
  const fieldMismatches = ACCURACY_FIELDS.map((field) => {
    const count = mismatches.filter((item) => item.field === field).length;
    return { field, mismatches: count, accuracy: denominator === 0 ? 0 : ((denominator - count) / denominator) * 100 };
  });
  return {
    report_id: truth.report_id,
    ground_truth_count: denominator,
    extracted_count: extracted.tests.length,
    exact_matches: exactMatches,
    match_rate: denominator === 0 ? 0 : (exactMatches / denominator) * 100,
    field_mismatches: fieldMismatches,
    mismatches,
    missing_tests: missingTests,
    extra_tests: extraTests,
  };
}

export function renderAccuracyReport(comparison: AccuracyComparison): string {
  const mismatchRows = comparison.field_mismatches
    .map((item) => `| \`${item.field}\` | ${item.mismatches} | ${item.accuracy.toFixed(1)}% |`).join('\n');
  const detailRows = comparison.mismatches.length
    ? comparison.mismatches.map((item) => `| ${item.test_name} | \`${item.field}\` | ${item.expected} | ${item.extracted} |`).join('\n')
    : '| — | — | — | — |';
  const missing = comparison.missing_tests.length ? comparison.missing_tests.map((name) => `- ${name}`).join('\n') : '- None';
  const extra = comparison.extra_tests.length ? comparison.extra_tests.map((name) => `- ${name}`).join('\n') : '- None';
  return [
    `## ${comparison.report_id}`,
    '',
    `- Ground-truth tests: ${comparison.ground_truth_count}`,
    `- Extracted tests: ${comparison.extracted_count}`,
    `- Exact test matches: ${comparison.exact_matches}`,
    `- Exact match rate: ${comparison.match_rate.toFixed(1)}%`,
    '',
    '### Field-level accuracy',
    '',
    '| Field | Mismatches | Accuracy |',
    '|---|---:|---:|',
    mismatchRows,
    '',
    '### Every field mismatch',
    '',
    '| Test | Field | Expected | Extracted |',
    '|---|---|---|---|',
    detailRows,
    '',
    '### Missing tests',
    '', missing,
    '',
    '### Unexpected extracted tests',
    '', extra,
    '',
  ].join('\n');
}
