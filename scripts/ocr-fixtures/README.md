# Synthetic OCR fixtures

All documents, identifiers and measurements in this folder are synthetic. Never replace them with real patient records.

## Generate the reports and fixture JSON

```sh
npm run generate:synthetic-reports
```

The generator creates three HTML reports and paired `*-ground-truth.json` / `*-extracted.json` fixtures:

- CBC: includes numeric values and a qualitative `Negative` result. Its simulated OCR output deliberately has a wrong hemoglobin value/unit and misses the white-blood-cell row so the report demonstrates mismatch detection.
- Chemistry: includes glucose in two units and a one-sided TSH range (`<4.2`).
- Special chemistry: includes a one-sided cholesterol range (`<200`) and a qualitative `Negative` result.

The extraction JSON is a deterministic simulated OCR fixture, not the output of Tesseract or a production extraction model.

## Run the accuracy report

```sh
npm run report:accuracy
```

This compares every `*-extracted.json` with its matching `*-ground-truth.json` and writes `docs/marwan/ACCURACY_REPORT.md`. The report lists field-level accuracy and every field mismatch, including missing tests. It is an engineering fixture metric, not a clinical quality or diagnostic assessment.

## Render PDF/PNG samples manually

Open each HTML report in a browser and use **Print → Save as PDF**. For PNG testing, use the browser's screenshot or print-to-image workflow. The HTML reports include synthetic-data notices and print-friendly CSS. PDF/PNG output was not generated automatically because this repository does not include a PDF/image rendering dependency.
