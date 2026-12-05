import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

interface FixtureResult {
  test_name: string;
  canonical_test_key: string;
  value_text: string;
  value_number: number | null;
  unit: string | null;
  reference_range: { low: number | null; high: number | null; text: string | null };
  source_page: number;
  source_excerpt: string;
}

interface FixtureReport {
  report_id: string;
  file_name: string;
  title: string;
  collection_date: string;
  tests: FixtureResult[];
  extracted_tests?: FixtureResult[];
  html_rows: string;
}

const reports: FixtureReport[] = [
  {
    report_id: 'synthetic_cbc_001', file_name: 'synthetic-cbc-report.html', title: 'Complete Blood Count', collection_date: '06 Nov 2026',
    tests: [
      { test_name: 'Hemoglobin', canonical_test_key: 'hemoglobin', value_text: '13.8', value_number: 13.8, unit: 'g/dL', reference_range: { low: 12, high: 16, text: '12.0 - 16.0 g/dL' }, source_page: 1, source_excerpt: 'Hemoglobin 13.8 g/dL; reference 12.0 - 16.0' },
      { test_name: 'White blood cells', canonical_test_key: 'white_blood_cells', value_text: '7.4', value_number: 7.4, unit: '10^9/L', reference_range: { low: 4, high: 11, text: '4.0 - 11.0 10^9/L' }, source_page: 1, source_excerpt: 'White blood cells 7.4 10^9/L; reference 4.0 - 11.0' },
      { test_name: 'Platelets', canonical_test_key: 'platelets', value_text: '248', value_number: 248, unit: '10^9/L', reference_range: { low: 150, high: 400, text: '150 - 400 10^9/L' }, source_page: 1, source_excerpt: 'Platelets 248 10^9/L; reference 150 - 400' },
      { test_name: 'Urine nitrite', canonical_test_key: 'urine_nitrite', value_text: 'Negative', value_number: null, unit: null, reference_range: { low: null, high: null, text: 'Negative' }, source_page: 2, source_excerpt: 'Nitrite Negative' },
    ],
    extracted_tests: [
      { test_name: 'Hemoglobin', canonical_test_key: 'hemoglobin', value_text: '13.6', value_number: 13.6, unit: 'g/L', reference_range: { low: 12, high: 16, text: '12.0 - 16.0 g/dL' }, source_page: 1, source_excerpt: 'Synthetic OCR: Hemoglobin 13.6 g/L' },
      { test_name: 'Platelets', canonical_test_key: 'platelets', value_text: '248', value_number: 248, unit: '10^9/L', reference_range: { low: 150, high: 400, text: '150 - 400 10^9/L' }, source_page: 1, source_excerpt: 'Synthetic OCR: Platelets 248' },
      { test_name: 'Urine nitrite', canonical_test_key: 'urine_nitrite', value_text: 'Negative', value_number: null, unit: null, reference_range: { low: null, high: null, text: 'Negative' }, source_page: 2, source_excerpt: 'Synthetic OCR: Nitrite Negative' },
    ],
    html_rows: '<tr><td>Hemoglobin</td><td>13.8</td><td>g/dL</td><td>12.0 - 16.0</td></tr><tr><td>White blood cells</td><td>7.4</td><td>10^9/L</td><td>4.0 - 11.0</td></tr><tr><td>Platelets</td><td>248</td><td>10^9/L</td><td>150 - 400</td></tr><tr><td>Urine nitrite</td><td>Negative</td><td>—</td><td>Negative</td></tr>',
  },
  {
    report_id: 'synthetic_chemistry_002', file_name: 'synthetic-chemistry-report.html', title: 'Clinical Chemistry', collection_date: '05 Oct 2026',
    tests: [
      { test_name: 'Glucose', canonical_test_key: 'glucose', value_text: '95', value_number: 95, unit: 'mg/dL', reference_range: { low: 70, high: 99, text: '70 - 99 mg/dL' }, source_page: 1, source_excerpt: 'Glucose 95 mg/dL; reference 70 - 99' },
      { test_name: 'Glucose', canonical_test_key: 'glucose_mmol', value_text: '5.3', value_number: 5.3, unit: 'mmol/L', reference_range: { low: 3.9, high: 5.5, text: '3.9 - 5.5 mmol/L' }, source_page: 1, source_excerpt: 'Glucose 5.3 mmol/L; reference 3.9 - 5.5' },
      { test_name: 'Thyroid stimulating hormone', canonical_test_key: 'tsh', value_text: '2.1', value_number: 2.1, unit: 'mIU/L', reference_range: { low: null, high: 4.2, text: '<4.2 mIU/L' }, source_page: 1, source_excerpt: 'TSH 2.1 mIU/L; reference <4.2' },
    ],
    html_rows: '<tr><td>Glucose</td><td>95</td><td>mg/dL</td><td>70 - 99</td></tr><tr><td>Glucose</td><td>5.3</td><td>mmol/L</td><td>3.9 - 5.5</td></tr><tr><td>Thyroid stimulating hormone</td><td>2.1</td><td>mIU/L</td><td>&lt;4.2</td></tr>',
  },
  {
    report_id: 'synthetic_special_003', file_name: 'synthetic-special-report.html', title: 'Special Chemistry and Qualitative Results', collection_date: '12 Nov 2026',
    tests: [
      { test_name: 'Total cholesterol', canonical_test_key: 'total_cholesterol', value_text: '185', value_number: 185, unit: 'mg/dL', reference_range: { low: null, high: 200, text: '<200 mg/dL' }, source_page: 1, source_excerpt: 'Total cholesterol 185 mg/dL; reference <200' },
      { test_name: 'Urine nitrite', canonical_test_key: 'urine_nitrite', value_text: 'Negative', value_number: null, unit: null, reference_range: { low: null, high: null, text: 'Negative' }, source_page: 1, source_excerpt: 'Urine nitrite Negative' },
    ],
    html_rows: '<tr><td>Total cholesterol</td><td>185</td><td>mg/dL</td><td>&lt;200</td></tr><tr><td>Urine nitrite</td><td>Negative</td><td>—</td><td>Negative</td></tr>',
  },
];

async function main(): Promise<void> {
  const directory = resolve('scripts/ocr-fixtures');
  await mkdir(directory, { recursive: true });
  for (const report of reports) {
    const dataset = { report_id: report.report_id, tests: report.tests };
    const extractedDataset = { report_id: report.report_id, tests: report.extracted_tests ?? report.tests };
    const html = `<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><title>${report.title} — Synthetic Report</title><style>@page{size:A4;margin:22mm}body{font:15px/1.55 Arial,sans-serif;color:#18212b}h1{font-size:22px}.notice{font-weight:700;color:#8a3b16}table{width:100%;border-collapse:collapse;margin-top:24px}th,td{border:1px solid #8795a3;padding:10px;text-align:left}th{background:#edf2f6}</style></head><body><h1>${report.title}</h1><p class="notice">SYNTHETIC TEST DATA — NOT A REAL PATIENT REPORT</p><p>Report ID: ${report.report_id} · Collection date: ${report.collection_date} · Patient reference: PATIENT-DEMO-001</p><table><thead><tr><th>Test</th><th>Result</th><th>Unit</th><th>Reference interval</th></tr></thead><tbody>${report.html_rows}</tbody></table><p>All identifiers and measurements are synthetic OCR test fixtures.</p></body></html>\n`;
    await Promise.all([
      writeFile(resolve(directory, report.file_name), html, 'utf8'),
      writeFile(resolve(directory, `${report.report_id.replaceAll('_', '-')}-ground-truth.json`), `${JSON.stringify(dataset, null, 2)}\n`, 'utf8'),
      writeFile(resolve(directory, `${report.report_id.replaceAll('_', '-')}-extracted.json`), `${JSON.stringify(extractedDataset, null, 2)}\n`, 'utf8'),
    ]);
  }
  process.stdout.write(`Generated ${reports.length} synthetic HTML reports and matching extraction/ground-truth JSON fixtures in ${directory}\n`);
}

await main();
