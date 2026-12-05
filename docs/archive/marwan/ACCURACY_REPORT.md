# Synthetic lab extraction accuracy report

**Provenance: extraction produced by: OCR service + mock LLM; this measures the plumbing, not model quality.**

This is an engineering comparison against synthetic source-report ground truth, not a clinical quality assessment. The mock LLM is deterministic and is not a measurement of a production model. OCR output and all mismatches are reported as observed; no values are corrected for scoring.

## Fixture results

| Fixture | GT tests | Extracted | Matched | OCR pages |
|---|---:|---:|---:|---:|
| `synthetic-cbc-selectable.pdf` | 4 | 4 | 4 | 2 |
| `synthetic-chemistry-selectable.pdf` | 3 | 3 | 3 | 1 |
| `synthetic-bilingual-selectable.pdf` | 2 | 2 | 2 | 1 |
| `synthetic-cbc-scanned.pdf` | 4 | 4 | 4 | 2 |
| `synthetic-cbc-scan.png` | 3 | 3 | 3 | 1 |
| `synthetic-bilingual-chemistry.png` | 3 | 3 | 3 | 1 |
| `synthetic-qualitative-report.jpg` | 2 | 2 | 2 | 1 |

## Field-level exact accuracy

| Field | Correct / total | Accuracy |
|---|---:|---:|
| `test_name` | 21 / 21 | 100.0% |
| `canonical_test_key` | 19 / 21 | 90.5% |
| `value_text` | 21 / 21 | 100.0% |
| `value_number` | 21 / 21 | 100.0% |
| `unit` | 21 / 21 | 100.0% |
| `reference_range.low` | 21 / 21 | 100.0% |
| `reference_range.high` | 21 / 21 | 100.0% |
| `reference_range.text` | 0 / 21 | 0.0% |
| `source_page` | 21 / 21 | 100.0% |
| `source_excerpt` | 11 / 21 | 52.4% |

## Every mismatch

| Fixture | Test | Field | Expected | Extracted |
|---|---|---|---|---|
| `synthetic-cbc-selectable.pdf` | Hemoglobin | `reference_range.text` | "12.0 - 16.0 g/dL" | "12.0-16.0" |
| `synthetic-cbc-selectable.pdf` | White blood cells | `reference_range.text` | "4.0 - 11.0 10^9/L" | "4.0-11.0" |
| `synthetic-cbc-selectable.pdf` | White blood cells | `source_excerpt` | "White blood cells 7.4 10^9/L; reference 4.0 - 11.0" | "White blood cells 7.4 10 9/1 reference 4.0 - 11.0" |
| `synthetic-cbc-selectable.pdf` | Platelets | `reference_range.text` | "150 - 400 10^9/L" | "150-400" |
| `synthetic-cbc-selectable.pdf` | Platelets | `source_excerpt` | "Platelets 248 10^9/L; reference 150 - 400" | "Platelets 248 10%9/L; reference 150 - 400" |
| `synthetic-cbc-selectable.pdf` | Urine nitrite | `reference_range.text` | "Negative" | null |
| `synthetic-chemistry-selectable.pdf` | Glucose | `reference_range.text` | "70 - 99 mg/dL" | "70-99" |
| `synthetic-chemistry-selectable.pdf` | Glucose | `canonical_test_key` | "glucose_mmol" | "glucose" |
| `synthetic-chemistry-selectable.pdf` | Glucose | `reference_range.text` | "3.9 - 5.5 mmol/L" | "3.9-5.5" |
| `synthetic-chemistry-selectable.pdf` | Thyroid stimulating hormone | `reference_range.text` | "<4.2 mIU/L" | "<4.2" |
| `synthetic-chemistry-selectable.pdf` | Thyroid stimulating hormone | `source_excerpt` | "TSH 2.1 mIU/L; reference <4.2" | "TSH 2.1 mlU/L; reference <4.2" |
| `synthetic-bilingual-selectable.pdf` | Total cholesterol | `reference_range.text` | "<200 mg/dL" | "<200" |
| `synthetic-bilingual-selectable.pdf` | Total cholesterol | `source_excerpt` | "Total cholesterol 185 mg/dL; reference <200" | "‎Total cholesterol 185 mg/dL; reference <200" |
| `synthetic-bilingual-selectable.pdf` | Urine nitrite | `reference_range.text` | "Negative" | null |
| `synthetic-bilingual-selectable.pdf` | Urine nitrite | `source_excerpt` | "Urine nitrite Negative" | "‎Urine nitrite Negative" |
| `synthetic-cbc-scanned.pdf` | Hemoglobin | `reference_range.text` | "12.0 - 16.0 g/dL" | "12.0-16.0" |
| `synthetic-cbc-scanned.pdf` | White blood cells | `reference_range.text` | "4.0 - 11.0 10^9/L" | "4.0-11.0" |
| `synthetic-cbc-scanned.pdf` | White blood cells | `source_excerpt` | "White blood cells 7.4 10^9/L; reference 4.0 - 11.0" | "White blood cells 7.4 10~9/L; reference 4.0 - 11.0" |
| `synthetic-cbc-scanned.pdf` | Platelets | `reference_range.text` | "150 - 400 10^9/L" | "150-400" |
| `synthetic-cbc-scanned.pdf` | Platelets | `source_excerpt` | "Platelets 248 10^9/L; reference 150 - 400" | "Platelets 248 10~9/L; reference 150 - 400" |
| `synthetic-cbc-scanned.pdf` | Urine nitrite | `reference_range.text` | "Negative" | null |
| `synthetic-cbc-scan.png` | Hemoglobin | `reference_range.text` | "12.0 - 16.0 g/dL" | "12.0-16.0" |
| `synthetic-cbc-scan.png` | White blood cells | `reference_range.text` | "4.0 - 11.0 10^9/L" | "4.0-11.0" |
| `synthetic-cbc-scan.png` | White blood cells | `source_excerpt` | "White blood cells 7.4 10^9/L; reference 4.0 - 11.0" | "White blood cells 7.4 10*9/L; reference 4.0-11.0" |
| `synthetic-cbc-scan.png` | Platelets | `reference_range.text` | "150 - 400 10^9/L" | "150-400" |
| `synthetic-cbc-scan.png` | Platelets | `source_excerpt` | "Platelets 248 10^9/L; reference 150 - 400" | "Platelets 248 10~*9/L; reference 150 - 400" |
| `synthetic-bilingual-chemistry.png` | Glucose | `reference_range.text` | "70 - 99 mg/dL" | "70-99" |
| `synthetic-bilingual-chemistry.png` | Glucose | `canonical_test_key` | "glucose_mmol" | "glucose" |
| `synthetic-bilingual-chemistry.png` | Glucose | `reference_range.text` | "3.9 - 5.5 mmol/L" | "3.9-5.5" |
| `synthetic-bilingual-chemistry.png` | Thyroid stimulating hormone | `reference_range.text` | "<4.2 mIU/L" | "<4.2" |
| `synthetic-bilingual-chemistry.png` | Thyroid stimulating hormone | `source_excerpt` | "TSH 2.1 mIU/L; reference <4.2" | "TSH 2.1 mlU/L; reference <4.2" |
| `synthetic-qualitative-report.jpg` | Total cholesterol | `reference_range.text` | "<200 mg/dL" | "<200" |
| `synthetic-qualitative-report.jpg` | Urine nitrite | `reference_range.text` | "Negative" | null |

## Interpretation

- This evaluates local OCR, the deterministic mock LLM adapter (or explicitly selected gateway), and the pure parse/validation service against synthetic reports.
- The mock LLM is a deterministic fixture parser, not a learned model. These numbers measure pipeline wiring and OCR sensitivity only; they do not estimate Ollama or clinical extraction quality.
- OCR spelling, punctuation, unit and source-excerpt differences remain visible as mismatches. Qualitative results may be marked uncertain by the review rules even when the text is captured.
