import { readdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, basename } from 'node:path';
import { z } from 'zod';
import { compareDatasets, renderAccuracyReport, type AccuracyDataset } from './accuracy-report-logic.ts';

const ResultSchema = z.object({
  test_name: z.string().min(1),
  canonical_test_key: z.string().nullable().optional(),
  value_text: z.string(),
  value_number: z.number().finite().nullable(),
  unit: z.string().nullable(),
  reference_range: z.object({
    low: z.number().finite().nullable(),
    high: z.number().finite().nullable(),
    text: z.string().nullable().optional(),
  }).strict(),
  source_page: z.number().int().positive(),
  source_excerpt: z.string().optional(),
}).strict();
const DatasetSchema = z.object({ report_id: z.string().min(1), tests: z.array(ResultSchema) }).strict();

async function main(): Promise<void> {
  const fixtureDirectory = resolve(process.argv[2] ?? 'scripts/ocr-fixtures');
  const outputPath = resolve(process.argv[3] ?? 'docs/marwan/ACCURACY_REPORT.md');
  try {
    const files = await readdir(fixtureDirectory);
    const extractedFiles = files.filter((name) => name.endsWith('-extracted.json')).sort();
    const sections: string[] = [];
    for (const extractedFile of extractedFiles) {
      const truthFile = extractedFile.replace(/-extracted\.json$/, '-ground-truth.json');
      if (!files.includes(truthFile)) continue;
      const [extractedRaw, truthRaw] = await Promise.all([
        readFile(resolve(fixtureDirectory, extractedFile), 'utf8'),
        readFile(resolve(fixtureDirectory, truthFile), 'utf8'),
      ]);
      const extracted = DatasetSchema.parse(JSON.parse(extractedRaw) as unknown) as AccuracyDataset;
      const truth = DatasetSchema.parse(JSON.parse(truthRaw) as unknown) as AccuracyDataset;
      sections.push(renderAccuracyReport(compareDatasets(extracted, truth)));
    }
    if (sections.length === 0) throw new Error('No matching synthetic extraction/ground-truth pairs were found.');
    await writeFile(outputPath, [
      '# OCR extraction accuracy report',
      '',
      '> Synthetic fixture comparison only. This is an engineering extraction metric, not a clinical quality or diagnostic assessment.',
      '',
      `Fixture pairs compared: ${sections.length}`,
      '',
      ...sections,
    ].join('\n'), 'utf8');
    process.stdout.write(`Accuracy report written to ${basename(outputPath)} (${sections.length} synthetic fixture pairs)\n`);
  } catch {
    process.stderr.write('Could not read or validate the synthetic accuracy fixtures. Check the JSON structure and fixture paths.\n');
    process.exitCode = 1;
  }
}

if (process.argv[1]?.replaceAll('\\', '/').endsWith('/accuracy-report.ts')) await main();
