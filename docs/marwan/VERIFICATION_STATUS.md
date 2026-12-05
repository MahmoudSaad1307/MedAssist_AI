# Verification status — Marwan: Files & Lab Results

Last updated: 2026-12-04. Results come from the owner's Windows machine (Node 22) unless noted.

## Verified (before the F1–F3 wiring in the last section)

| Check | Result |
|---|---|
| `npx tsc -b` after merging `origin/main` | pass (no output) |
| `npx vitest run` after merging `origin/main` | **24 files, 120 tests passed** |
| `npx eslint e2e` | pass |
| `npx playwright test` (chromium) | **31 passed on 2026-11-21, before the merge.** Not re-run since `main` introduced `ProtectedRoute` and the auth store. The medical-records axe specs were updated to sign in as the demo doctor (`medassist_auth_user` / `medassist_auth_token`); that change is **unverified**. |
| `npx vite build` | **not re-run** after the final fixes |
| `npx eslint .` | fails only on `beshoy/lib/transcribe.code.js` (top-level `return`, comes from `main`, not from this branch) |

## Written but not yet run (F1–F3 wiring)

Added after the last verified run, without a compiler or test runner available:

- `api/medical-records.gateway.ts` (mappers, fail-closed wrapper, XHR upload with progress)
- `api/medical-records.http.ts` (F1, F2, F3 real), `api/medical-records.service.ts` (endpoint IDs F1/F2/F3)
- `api/use-open-original-document.ts` (authenticated original-file viewer, real only when F3 is `real`)
- `api/use-active-patient-id.ts`, plus `MedicalDocumentsPage` and `UploadPanel` using it
- `source.opened` message in `medicalRecordsLab.json` (EN/AR) and `SourceViewer.tsx`
- `api/medical-records.http.test.ts` rewritten (mapping, fail-closed 503, upload progress/cancel/errors)

Run `npx tsc -b && npx eslint src e2e && npx vitest run` before relying on any of it.
All F endpoints still default to `mock` in `endpoints.config.ts`, so default behaviour is unchanged.

## What is real and what is mock

- F1 upload, F2 list, F3 get and the original-file viewer have a real HTTP path (set the endpoint to `real` in the Dev Panel).
- Extractions, review, trends, explanations and retry run on the stateful mock only: the gateway has no matching endpoints, and F5/F7 differ from the UI contract.
- See `F1-F7_GAP_ANALYSIS.md` for the safety problems found in the gateway and migration, and the open questions for Mahmoud, Karim and Nourhan.
- n8n workflows: authored and statically checked only. Import, Docker, Postgres, Postman and the end-to-end smoke test have not been run (`n8n/N8N_REPORT.md`).

## Still manual

See `TASK3_MANUAL_CHECKS.md`: real screen readers (NVDA/VoiceOver), 200 % zoom/reflow, visual RTL review, mobile viewport, and opening a real original file once F3 is live.

## Shared files changed (need teammates' sign-off)

`src/styles/index.css` (`@custom-variant dark`), `src/styles/tokens.css` (`--text-muted`), `src/shared/ui/Button.tsx`, `src/shared/ui/Skeleton.tsx`,
`src/dev/DevPanel.tsx`, `src/features/home/pages/HomePage.tsx`, `src/features/_registry/feature-registry.ts`, `src/core/i18n/*`, `package.json`, `playwright.config.ts`, `e2e/a11y.spec.ts`.
See `SHARED_CHANGES_APPLIED.md`. Note: 30+ other places in the app still use white text on teal-600 (3.66:1); only Button and the Dev Panel were changed.
`PatientLabsPage.tsx` came from `main` and was rewritten to read validated observations instead of a hard-coded array.
