# Python lab pipeline: step 3 (review F5) and frontend wiring

Synthetic data only. Not yet run by the author of this note: run the checks at the bottom first.

## Backend

| Piece | File |
|---|---|
| Review rules (verify / correct / flag, version check, uncertainty gate, plausibility) | `gateway/services/medical_records/lab_logic.py` (`apply_review`) |
| Per-result review state with compare-and-set on `version` | `gateway/services/medical_records/repository.py` (`save_review`) |
| Route `POST /api/labs/{document_id}/review` | `gateway/routes/documents.py` |
| Safety migration (flagged removes observation, evidence immutable) | `db/migrations/007_lab_review.sql` |
| HTTP tests | `gateway/tests/test_medical_review.py` |

Decisions in this step:

- The deprecated batch body (`{"decisions": [...]}`) is no longer accepted. It skipped the version check,
  the uncertainty gate and the plausibility check. It now fails validation with 400 `INVALID_INPUT`.
  The old function `_submit_legacy_review` and its models are still in the file but unreachable; delete them.
- Review needs a signed-in doctor or admin. The service key alone gets 403.
- Verifying is not approving a patient-facing explanation. That stays a separate gate.

## Frontend

- `medical-records.gateway.ts`: documents now keep `page_count` and `error_message`; new strict mappers for
  extractions (`mapGatewayExtraction`, `mapGatewayExtractionList`).
- `medical-records.http.ts`: F4 retry, F8 extractions and F5 review are real. Network failure becomes 503
  (never mock data). F5 needs the document id; it is remembered when extractions are loaded.
- `medical-records.service.ts`: retry, extractions and review route through F4, F8 and F5.
- `endpoints.config.ts`: new `F8` (`GET /api/documents/:id/extractions`), mode `mock`.
- `DevPanel.tsx`: F1-F5 and F8 can now be switched.

**Switch F1, F2, F3, F4, F5, F7, F8 and F9 to real together.** A real document with mock extractions or
mock trends would be misleading. Only explanations (F6) are still mock/unavailable.

## Step 4: trends (F7) and validated observations (F9)

- `GET /api/patients/{id}/lab-observations` (F9, proposed) returns `{items,total}` of doctor-verified values.
- `GET /api/patients/{id}/lab-trends?test=KEY` (F7) returns `{canonical_test_key,items,total}` for one test.
- Both read the lab tables through `select_validated_observations()`. Pending, corrected-but-unverified,
  flagged and undated results are never returned, and the n8n forward and the unfiltered `observations`
  table read were removed from F7.
- F7 refuses mixed units with 409 `UNIT_MISMATCH` (a proposed new error code, needs Arabic text in
  `errors.json`). Units are compared as written (case-insensitive); nothing is converted.
- A signed-in patient can read only their own data (403 otherwise). Doctors and admins can read any patient.
- Tests: `gateway/tests/test_medical_trends.py` and the F7/F9 block in `medical-records.http.test.ts`.

## Before it works in production

1. Apply migrations 006 and 007 on Neon.
2. Render needs `tesseract-ocr`, `tesseract-ocr-ara` and `poppler-utils` (in `gateway/Dockerfile`) for scans.
3. Set `MEDASSIST_WEBHOOK_KEY` and `MEDASSIST_JWT_SECRET` to private values (the code falls back to a public default).

## Checks

```powershell
py -m pytest gateway/tests -q
npx tsc -b
npx vitest run
```
