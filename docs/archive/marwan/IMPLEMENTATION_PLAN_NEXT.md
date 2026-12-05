# Marwan: implementation plan for the remaining work

Repo: `D:\coding\MedAssist_AI`. Read first: `docs/marwan/HANDOFF_NEXT_CHAT.md`, `docs/marwan/PYTHON_PIPELINE_STEP2.md`, `PYTHON_PIPELINE_STEP3.md`, `MedAssist_Team_Assignments.pdf` (Marwan, pp. 3-4, shared rules p. 7).

## Rules for every stage

- Synthetic data only. Decision support only: no diagnosis, no prescription, no treatment change.
- Doctor review before anything patient-facing. Verifying a lab value is NOT approving an explanation.
- The frontend talks only to the gateway. n8n workflows are not mine. Do not invent endpoint ids; F1-F9 are registered.
- No PHI in logs or error messages. Never claim an endpoint is integrated if it is not.
- Small verifiable stages: inspect, plan, implement, summarize, list what needs a teammate. I cannot run code on the user's machine: always end with the commands for the user to run and wait for the result.
- Checks after every stage: `py -m pytest gateway/tests -q`, `npx tsc -b`, `npx vitest run`.
- Every new screen: English + Arabic (i18next, RTL), keyboard only, ARIA, text equivalent for audio, alt text/table for charts, status never by colour alone.
- Do not start the next stage without the user saying go.

## Current state (all green at the time of writing)

Done: lab logic port, upload + OCR pipeline (F1-F4, F8), review F5, trends F7, validated observations F9, explanations F6 backend + frontend (retrieval disabled by default), signed-in access and patient scoping on document routes, storage fields hidden, startup refuses default secrets in production.

## Stage A. Live end-to-end run (do this first)

Goal: find what unit tests cannot.
1. User applies migrations 006, 007, 008 on Neon; Render has `tesseract-ocr`, `tesseract-ocr-ara`, `poppler-utils`, private `MEDASSIST_WEBHOOK_KEY` and `MEDASSIST_JWT_SECRET`; Vercel proxy uses the same new key; `VITE_API_KEY` removed from the browser bundle.
2. Switch F1-F5, F7, F8, F9 to `real` (F6 only if retrieval exists).
3. Manual run: upload PDF and scanned PNG -> processing -> review (verify/correct/flag) -> trend -> logout/patient checks.
4. Fix whatever breaks. Write the findings into `docs/marwan/E2E_RUN_NOTES.md`.
Acceptance: the whole flow works against Postgres; no mock data shown for a real document.

## Stage B. Automatic classification (assignment gap)

Files: `gateway/services/medical_records/processing.py`, `lab_logic.py`, a new `classification.py`, tests.
- After text extraction, classify into laboratory / imaging / medication / clinical-history: rules first (keywords/line patterns), LLM via `/api/llm` only as fallback with a strict JSON schema and low temperature, minimal text sent.
- Store the suggested category and its source (`rule` | `ai` | `user`) without overwriting the user's choice silently; the UI shows "suggested: X" and the doctor can correct it (needs a small F-endpoint decision: propose it in the contract, do not invent an id).
- Audit every AI call (user, time, model, prompt version, workflow id).
Acceptance: tests on synthetic documents of all four categories incl. ambiguous ones; ambiguous results are marked uncertain, never forced.

## Stage C. Original file beside the extraction (assignment gap)

Files: `src/features/medical-records/pages/DocumentDetailPage.tsx`, `LabReportReviewPage.tsx`, new `SourceViewer` component, `medical-records.gateway.ts`.
- Open the original through the authenticated `/api/files/{document_id}` using `fetch` with the Authorization header and a blob URL (a plain link/iframe cannot send the token). Revoke the URL on unmount.
- PDF: show the cited page; image: show the image. Highlight/jump to `source_page`. Keyboard operable; text alternative: the quoted `source_excerpt` stays visible.
- Patients never get this viewer.
Acceptance: component tests (blob handling, error state), axe clean, Arabic/RTL checked.

## Stage D. Patient-facing explanation page + audio

Files: new page under `src/features/medical-records/pages/`, route registration in `_registry/feature-registry.ts`, role guard, i18n.
- Roles: allow `patient` only for this page; the document/review pages stay doctor/admin.
- States: approved explanation, 403 `CONTENT_NOT_APPROVED` ("waiting for doctor approval"), none yet, error. Never show a draft or stale explanation.
- Text + sources always shown; audio via the shared TTS service (Mahmoud's, text in / audio url out) with a visible transcript, speed control 0.75x-2x, pause/resume.
- Decision needed from the user first: do patients see lab explanations in this release?
Acceptance: tests for each state, Arabic/RTL, keyboard and screen reader notes in `TASK3_MANUAL_CHECKS.md`.

## Stage E. Enable `edit` for explanations in the UI

Backend already supports `edit` (replaces text and approves in one step). Frontend: request type with `'edit'` + `edited_text`, mock, the card (button currently disabled with `explainer.editContractUnavailable`), i18n strings, tests (length limit, empty text, stale draft 409).

## Stage F. Accuracy report on generated files

Files: `docs/marwan/ACCURACY_REPORT.md`, a generator script under `scripts/`.
- Generate synthetic lab report PDFs and scanned images (several templates, values, units, one-sided ranges, qualitative results, OCR noise).
- Compare extracted vs source values; report exact match, uncertain-flagged, wrong-and-confident (the number that must be zero), missed rows.
Acceptance: the report is produced by a script the user can re-run; no real data.

## Stage G. Contract, docs, cleanup

- Update `docs/marwan/PROPOSED_CONTRACT.md` for F4-F9 and the new error codes (`UNIT_MISMATCH`, `KNOWLEDGE_UNAVAILABLE`, `NO_SOURCES_FOUND`, `NO_VALIDATED_RESULTS`, `CONTENT_NOT_APPROVED`, `EXPLANATION_STALE`, `EXPLANATION_NOT_FOUND`, `VERSION_CONFLICT`, `RESULT_NOT_FOUND`). Send to Mahmoud, Karim, Nourhan for sign-off.
- Rewrite `INTEGRATION.md` and `MARWAN_CONTRIBUTION.md` (they still describe n8n/mock); mark the old n8n lab workflows as superseded.
- Contract mismatches: F2 `{documents}` -> `{items,total}` (adapter + tests), F3 `NOT_FOUND` -> `DOCUMENT_NOT_FOUND`.
- Upload: check size before reading the whole file (stream/limit).
- Confirm every AI action writes an audit record (user, time, model, prompt version, workflow id), including the extraction LLM fallback.
- Decide with the team: admins verifying lab values / approving explanations; the unused `lab_validated_observations` view (migration 005); shared `CONTENT_NOT_APPROVED` wording.

## Stage H. Accessibility and E2E hardening

- Playwright + `@axe-core/playwright` for all `/medical-records*` routes, English and Arabic, light and dark; add them to `e2e/`.
- Manual checks: NVDA/VoiceOver on review and charts, 200% zoom, dark-mode contrast, real Arabic layout of the range bar and tables (`TASK3_MANUAL_CHECKS.md`).

## Stage I. Real retrieval (blocked on Nourhan)

Add one branch in `gateway/clients/knowledge_client.py` `search()` (set `MEDASSIST_KNOWLEDGE_MODE`). Options: (A) her n8n via `N8N_BASE_URL`; (B) Python + pgvector in Neon using `/api/embed`. Keep: query = test name only (never values or patient data), fail closed with `NO_SOURCES_FOUND`, sources normalised (`page`/`url` -> null). Then run Stage A for F6.

## Dependencies on teammates

- Mahmoud: contract sign-off, shared TTS endpoint, proxy/secrets, shared-file edits, timeouts for large uploads.
- Karim: approval gate decisions for `lab_explanation` (own table today), audit action names.
- Nourhan: retrieval (Stage I), source object shape, Arabic/English passages for common lab tests.

## Suggested order

A -> B + C -> D + E -> F -> G -> H -> I (I can move earlier if Nourhan is ready).
