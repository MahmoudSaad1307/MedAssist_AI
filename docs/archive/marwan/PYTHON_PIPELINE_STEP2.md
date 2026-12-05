# Python lab pipeline — step 2 (document processing, F1–F4, F8)

Replaces the n8n `document-processing` flow for F1–F4. Lives in the gateway; no n8n involved.
Synthetic data only. Branch: `marwan/lab-results`.

## What runs where

| Piece | File |
|---|---|
| Routes F1–F4, F8 | `gateway/routes/documents.py` |
| Background pipeline | `gateway/services/medical_records/processing.py` |
| PDF text + optional OCR | `.../text_extraction.py` |
| Rule parser, LLM fallback, validation | `.../extraction.py`, `.../lab_logic.py` |
| Persistence (memory + PostgreSQL) | `.../repository.py` |
| Schema changes (additive) | `db/migrations/006_lab_pipeline.sql` |

Flow: `uploaded|failed → processing → needs-review | failed`. F1 returns 201 immediately and processing
runs as a FastAPI background task; the UI polls F3.

## Needs team approval (not yet in `api-contract.md`)

1. **F8 `GET /api/documents/{document_id}/extractions`** (doctor/admin). Returns `{items, total}` in exactly
   the shape of the frontend `LabExtractionSchema`. Not registered in `endpoints.config.ts` yet.
2. **F4 `POST /api/documents/{id}/analyze` doubles as retry.** Allowed only from `uploaded` or `failed`.
3. **New error codes:** `DOCUMENT_NOT_FOUND` (404), `PROCESSING_IN_PROGRESS` (409), `ALREADY_ANALYZED` (409).
   F3 still returns `NOT_FOUND` (unchanged, to avoid breaking existing behaviour).
4. **Run migration 006 on Neon** before deploying (columns used by the pipeline). Safe to re-run.
5. **Render:** OCR needs `tesseract-ocr`, `tesseract-ocr-ara`, `poppler-utils` (added to `gateway/Dockerfile`).
   Without them scanned files fail with "Text recognition is not available", text PDFs still work.

## Behaviour decisions (change if the team disagrees)

- Confidence: selectable-text rows 0.90; OCR rows 0.75 (below the 0.8 threshold, so a doctor must
  acknowledge); LLM-structured rows capped at 0.79. All rows start unreviewed (`pending`, version 1).
- The LLM is only a fallback when the rule parser finds nothing, and every row it returns must quote a line
  that literally exists in the page text; otherwise it is kept as uncertain with no numeric value.
- `report_date` is set only when the report states it unambiguously; otherwise null (keeps the result out of
  trends until known).
- Non-laboratory documents: text stored, status `needs-review`, zero extractions (open question: should these
  go straight to a different status?).
- Failures store a fixed message; exception text, file names and report content never reach
  `error_message` or audit records.
- F2/F3 no longer forward to n8n (those webhooks were not imported); F1/F4 no longer do either.

## Known limits

- OCR misreads superscripts: `10^9/L` came back as `10*9/L`, `10~9/L` and `10~*9/L` on the scanned fixtures.
  Left as read on purpose (no silent correction); the doctor fixes it in review.
- PostgreSQL code paths were written but not run against a database. Memory mode is covered by tests.
- Review (F5), trends (F7) and explanations (F6) still use the old code until their steps.
- The gateway still returns `storage_url` for uploaded files (public bucket) — separate security item.
