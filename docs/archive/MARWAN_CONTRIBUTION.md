# Marwan's Contribution — Files & Lab Results

**Current branch:** `marwan-task3-eslint-fixes`

## Feature scope and current state

The repository contains the Stage 1–5 mock-first implementation for `src/features/medical-records/`:

1. **Documents:** bilingual list/filter, upload validation with simulated progress/cancel, processing status, document detail, retry, and safe original-file placeholder.
2. **Lab review:** per-document extraction review, side-by-side source excerpt and extracted values, confidence/uncertainty acknowledgement, correction, verification, flag reason, stale-version conflict handling, and live status announcements.
3. **Validated observations/trends:** only verified, eligible numeric results with a report date are selected; patient, canonical test and unit consistency is required before charting. Every chart includes a text alternative and data table.
4. **Explanation drafts:** generated only from validated observations and mock source citations; pending/rejected explanations are not patient-visible; doctor approval is represented in the stateful mock.

All data remains synthetic and mock-only. No real OCR/Tesseract, Ollama, PostgreSQL, file transport, n8n workflow, or gateway endpoint is connected. The HTTP adapter deliberately returns a safe unavailable error until Mahmoud approves C1–C12 and assigns the contract IDs/paths. The service dispatches through `executeApiCall` with an unregistered empty key so the mock path still honors Dev Panel latency and forced errors. The mock module is dynamically imported only on that path.

## Safety invariants represented in code/tests

- Editing a verified draft changes its visible state to corrected and requires a separate verification.
- Uncertain, low-confidence, missing-confidence or unparseable extractions require explicit acknowledgement.
- Flagging clears the verified value; flagged/corrected/pending results are excluded from validated observations.
- Original extracted fields, source excerpt and source page remain unchanged by review.
- Trend selectors require a verified numeric value, canonical test key, unit and `report_date`; missing report dates are excluded.
- Mixed patient/test/unit observations are not charted as one series.
- Only approved explanations are patient-visible.
- Feature-generated errors and user-facing failure messages are generic and do not include health values.

## Proposed report-date change

`LabExtraction.report_date` (`YYYY-MM-DD | null`) is now included in the mock model and Zod schema. It represents the collection/report date printed on the report, not upload or review time. This is a **proposed contract change**, not an approved backend field; no endpoint or live integration uses it.

## Main modules

```text
src/features/medical-records/
├── models/       # snake_case types, strict Zod schemas, pure lab logic and tests
├── mocks/        # synthetic seed documents and extractions
├── api/          # interface, stateful mock, unavailable HTTP adapter, service, queries
├── components/   # upload, document table/timeline, review, source, chart and draft UI
└── pages/        # documents, document detail, lab review and explainer

docs/marwan/
├── PROPOSED_CONTRACT.md        # C1–C12; proposed only
├── SHARED_CHANGES_REQUEST.md   # owner decisions and outstanding shared requests
├── SHARED_CHANGES_APPLIED.md   # exact shared edits requiring teammate sign-off
├── TASK3_MANUAL_CHECKS.md      # real browser/AT checks; all remain unchecked
└── ACCURACY_REPORT.md          # generated synthetic fixture comparison

scripts/
├── accuracy-report.ts
├── accuracy-report-logic.ts
├── generate-synthetic-reports.ts
└── ocr-fixtures/               # 3 HTML reports + extracted/ground-truth JSON pairs
```

## Team dependencies / blocked integration

- **Mahmoud:** upload transport/progress and original-file access; approval of proposed contract and endpoint IDs/paths; gateway authentication/authorization; public `VITE_API_KEY` decision; audit ownership; async timeout/polling rules.
- **Karim:** lab-explanation approval entity type and readback; server-side patient visibility; edit semantics; reviewer identity and audit events.
- **Nourhan:** retrieval handoff, source shape/language availability, relevance cutoff and no-source policy.
- **Person 1:** documents/observations persistence and patient context.

The feature route guard is UX-only. Gateway/backend authorization remains mandatory. `VITE_API_KEY` is bundled into the browser and is not a secret or an authorization boundary.

## Shared-file changes

Limited changes were made to `Sidebar.tsx`, `HomePage.tsx`, `router.tsx`, the EN/AR common locale resources, `env.ts`, `src/styles/tokens.css`, `src/test/setup.ts`, `e2e/a11y.spec.ts`, `package.json`, and `.gitignore`. The exact changes and reasons are in `docs/marwan/SHARED_CHANGES_APPLIED.md`; teammate sign-off is still required. No endpoint registry, Dev Panel, mock runner, error catalog, shared Dropzone, education feature, or `api-contract.md` endpoint definition was changed for this task.

## Validation record

Last updated 2026-11-21. Current results are also in `docs/marwan/VERIFICATION_STATUS.md`.

| Command/check | Result |
|---|---|
| `npx tsc -b` (TypeScript 5.7.3) | **Passed** |
| `npx eslint .` | **Passed** |
| `npx vitest run` | **Passed:** 22 files, 111 tests (run on the owner's Windows machine) |
| `npx playwright test` | **Passed:** 31 tests, including axe with colour contrast for the 4 medical-records routes in EN/AR x light/dark |
| `npx vite build` | **Run once before merging** (not re-run after the final fixes) |
| `node --experimental-strip-types scripts/generate-synthetic-reports.ts` | Generates 3 synthetic report fixtures with ground-truth JSON |
| `npm run report:accuracy` | Generates `docs/marwan/ACCURACY_REPORT.md` (the CBC fixture deliberately contains a wrong value/unit and a missing test) |

Real screen reader, zoom/reflow, visual RTL and mobile checks are still manual: see `docs/marwan/TASK3_MANUAL_CHECKS.md`.
Everything runs on the mock API; no endpoint is registered or live.
