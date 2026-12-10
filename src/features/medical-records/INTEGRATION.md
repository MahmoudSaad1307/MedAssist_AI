# Marwan: Files & Lab Results

Updated 2026-12-08 (Stage G). Synthetic data only. Decision support only: no diagnosis, no prescription, no treatment change. Doctor review comes before anything patient-facing.

## What this feature does

1. **Documents:** upload (PDF, PNG, JPG, up to 20 MB), list, filter, detail, retry. Categories: laboratory, imaging, medication, clinical history. The user's chosen category is never overwritten; the classifier only stores a *suggestion* (`rule` or `ai`) next to it.
2. **Processing (Python gateway):** text is read from the PDF, or by OCR (Tesseract) for scans and images. A rule parser reads result lines; an LLM fallback is used only when the rules find nothing, and every AI call is audited.
3. **Lab review:** a doctor sees the original file beside each extracted value and verifies, corrects or flags it. Original extracted values, excerpt and page are never overwritten.
4. **Validated observations and trends:** only doctor-verified values are used. Mixed units for one test are refused.
5. **Explanations:** a draft is written only from verified values and retrieved source passages, stays `pending` until a doctor approves, edits or rejects it, and a patient can read it only when approved.

## What is real and what is not

n8n was replaced by the Python gateway (`gateway/`). The old n8n lab workflows are **superseded** and must not be used.

| Area | State |
|---|---|
| Gateway code and tests | Written. `pytest`, `tsc` and `vitest` were green at the last run before Stage G; Stage G changes are **not yet run** (see below). |
| Live run against Postgres, Render and a real scanned PNG | **Not done** (Stage A). Everything below depends on it. |
| Endpoints F1 to F9 | Registered in `src/core/api/endpoints.config.ts`, default `mock`. **Not approved** by Mahmoud, Karim or Nourhan. See `docs/archive/marwan/PROPOSED_CONTRACT.md`. |
| Explanation retrieval | Off by default. Without it, drafting answers with `KNOWLEDGE_UNAVAILABLE` or `NO_SOURCES_FOUND`. Nothing is ever written from model knowledge. |
| Patient audio of explanations | Not built. Waits for Mahmoud's shared TTS endpoint. |
| Screen reader, zoom, real Arabic layout checks | Manual, not done: `docs/archive/marwan/TASK3_MANUAL_CHECKS.md`. |

Switch F1 to F5, F7, F8, F9 to `real` together. F6 stays `mock` until retrieval exists.

## Safety rules enforced in code and tests

- Review never overwrites the extracted value, excerpt or source page.
- A correction is not a verification; editing a verified value makes it unverified again.
- Uncertain, low-confidence, missing-confidence or unparseable values need an explicit acknowledgement before verification.
- A flagged result never exposes a verified value.
- Trends and explanations use only verified observations, one patient, one test, one unit.
- A patient sees an explanation only when it is approved and the verified values have not changed since (`EXPLANATION_STALE`, `CONTENT_NOT_APPROVED`).
- The reviewer identity comes from the signed-in token, never from the request body.
- Document routes need a signed-in user. The shared service key alone is refused. A patient reaches only their own records.
- Storage paths and URLs never leave the gateway. The original is opened through `GET /api/files/{document_id}`.
- Error messages contain no extracted values, excerpts or file names.
- Uploads over 20 MB are refused before they are loaded into memory.

## Known limits

- Extraction accuracy (`docs/ACCURACY_REPORT.md`, regenerated after the parser fix): 8 of 9 synthetic rows correct, 0 wrong-and-confident. The one miss is `White cell count 7,500`, which is read as ambiguous and flagged for the reviewer on purpose (7,500 could mean 7.5 in a decimal-comma report). It is a small generated set, not a clinical quality assessment. The three PNG cases have not been run because OCR is not installed locally.
- Admins can currently verify lab values and approve explanations. The assignment says doctors do. Decision pending with the team.
- The `lab_validated_observations` view (migration 005) reads only the old `lab_review_decisions` table and is unused.
- With real Supabase storage, uploads go to a signed URL and never touch the gateway's direct PUT. Its path check (exact issued path, same user, status `uploading`) covers local and memory mode only.
- The route guard in the browser is a convenience, not security. The gateway enforces access.

## Main modules

- `gateway/routes/documents.py`, `uploads.py`, `lab_explanations.py`: HTTP routes.
- `gateway/services/medical_records/`: lab logic, text extraction, parsing, classification, explanations, repositories.
- `src/features/medical-records/models/`: types, strict Zod schemas, pure lab logic.
- `src/features/medical-records/api/`: interface, stateful mock, HTTP adapter (`medical-records.http.ts`, `.gateway.ts`), service, queries.
- `src/features/medical-records/pages/`, `components/`: documents, detail, review, explainer. English and Arabic (`medicalRecords*.json`).
- `scripts/`: synthetic report generator and accuracy report.

## Before you rely on Stage G

```powershell
py -m pytest gateway/tests -q
npx tsc -b
npx vitest run
```
