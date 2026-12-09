import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const groundTruth = {
  report_id: 'synthetic_cbc_001',
  tests: [
    {
      test_name: 'Hemoglobin', canonical_test_key: 'hemoglobin', value_text: '13.8', value_number: 13.8,
      unit: 'g/dL', reference_range: { low: 12, high: 16, text: '12.0 - 16.0 g/dL' }, source_page: 1,
      source_excerpt: 'Hemoglobin .......... 13.8 g/dL     Reference range: 12.0 - 16.0',
    },
    {
      test_name: 'White blood cells', canonical_test_key: 'white_blood_cells', value_text: '7.4', value_number: 7.4,
      unit: '10^9/L', reference_range: { low: 4, high: 11, text: '4.0 - 11.0 10^9/L' }, source_page: 1,
      source_excerpt: 'WBC ................ 7.4 x10^9/L  Reference range: 4.0 - 11.0',
    },
    {
      test_name: 'Platelets', canonical_test_key: 'platelets', value_text: '248', value_number: 248,
      unit: '10^9/L', reference_range: { low: 150, high: 400, text: '150 - 400 10^9/L' }, source_page: 1,
      source_excerpt: 'Platelets ........... 248 x10^9/L  Reference range: 150 - 400',
    },
    {
      test_name: 'Urine nitrite', canonical_test_key: 'urine_nitrite', value_text: 'Negative', value_number: null,
      unit: null, reference_range: { low: null, high: null, text: 'Negative' }, source_page: 2,
      source_excerpt: 'Nitrite ............ Negative',
    },
  ],
};

const outputPath = resolve(process.argv[2] ?? 'scripts/ocr-fixtures/synthetic-cbc-ground-truth.json');
await mkdir(resolve(outputPath, '..'), { recursive: true });
await writeFile(outputPath, `${JSON.stringify(groundTruth, null, 2)}\n`, 'utf8');
process.stdout.write(`Synthetic ground truth written to ${outputPath}\n`);
