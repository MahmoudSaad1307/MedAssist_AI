# Marwan — Files & Lab Results

This feature owns the frontend foundation for:

1. Medical document records: Laboratory, Imaging, Medication, and Clinical history.
2. Lab extraction review: original OCR values/source excerpts remain immutable while doctor review decisions are stored separately.
3. Validated observations and trend selection: only verified numeric observations with a canonical test key, unit, and date are eligible; mixed units/patients/tests are not combined.
4. Grounded explanation drafts: only validated observations may be used; drafts remain pending until a doctor approves them.

## Current implementation boundary

The frontend is mock-first. All feature API calls pass through `executeApiCall` so the shared Dev Panel latency and forced-error behavior still apply. No Marwan endpoint ID, path, or webhook name has been assigned or registered. The HTTP adapter deliberately remains unavailable until C1–C12 are approved by the contract owner. See `docs/marwan/PROPOSED_CONTRACT.md` and `docs/marwan/SHARED_CHANGES_REQUEST.md`.

The mock stores synthetic document/extraction/review/explanation state in memory for the current browser session. It does not upload file bytes to a server, perform OCR, call Ollama, access PostgreSQL, or call n8n. Upload progress and cancellation are simulated; upload status advances from `uploaded` to `processing` and then `needs_review`. Seed records are synthetic only and none are pre-validated.

## Domain safety rules

- `extracted` values, source excerpt, source page, and original reference range are never overwritten by review.
- A correction changes the review state to `corrected`, increments the version, and is not eligible for observations/trends until a separate verification.
- Uncertain, low-confidence, missing-confidence, or unparseable values require an explicit acknowledgement before verification.
- Flagged results never expose a verified value.
- Trend selectors require verified observations with the same patient, canonical test key, and unit.
- Mixed units are not charted as one series.
- An explanation is patient-visible only when `review_status === 'approved'`.
- Error messages contain no extracted health values or source excerpts.
- The frontend is decision support only: no diagnosis, prescription, or treatment advice.

## Date semantics limitation

The frozen `LabExtraction` shape does not include a collection/report date. The pure selector falls back to the review date and the session mock substitutes the parent document's upload date as visibly documented placeholders. This must be replaced with a server-provided observation date before live trend data is trusted; see the open questions in `PROPOSED_CONTRACT.md`.

## Main modules

- `models/medical-records.ts`: frozen snake_case domain types and API request/response types.
- `models/medical-records.schemas.ts`: strict Zod wire schemas.
- `models/lab-logic.ts`: pure range, verification, edit invalidation, eligibility, trend and patient-visibility rules.
- `api/medical-records.api.ts`: API interface.
- `api/medical-records.mock.ts`: stateful synthetic mock.
- `api/medical-records.http.ts`: intentionally unreachable HTTP adapter until contract approval.
- `api/medical-records.service.ts`: `executeApiCall` dispatch; mock mode only.
- `api/medical-records.keys.ts`, `api/medical-records.queries.ts`: TanStack Query keys/hooks, upload progress/cancel and polling.
- `mocks/medical-records.data.ts`: synthetic seed data only; no validated seed observations.
- `docs/marwan/`: proposed contract and shared-owner change requests.
- `scripts/accuracy-report.ts`: compare OCR JSON against synthetic ground truth and write a Markdown accuracy report.
- `scripts/ocr-fixtures/`: synthetic printable reports, ground truth and sample extracted JSON.

## Next stages

Task 2 migrated document screens to `medicalRecordsDocs`, using query hooks and mock upload/list/detail flows. Task 3 migrated review/explainer screens to `medicalRecordsLab`, using review and validated-observation hooks. The original-file action remains a safe placeholder until authenticated page access is defined; edited explanation persistence remains blocked by the frozen approval request shape. See `docs/marwan/SHARED_CHANGES_REQUEST.md` and `docs/marwan/TASK3_MANUAL_CHECKS.md`.


## Authorization and public client configuration

The Medical Records doctor/admin route guard is a **UX-only** client-side restriction. It prevents accidental navigation by the current demo role, but it is not a security boundary. The gateway/backend must authenticate the user, enforce doctor/admin authorization on every request, and derive reviewer identity server-side. `VITE_API_KEY` is bundled into browser JavaScript because it is a Vite client variable; it must be treated as public and must not be relied on as a secret or user authorization credential. A decision from Mahmoud is required before any real patient data or live gateway calls are enabled.

## Report dates and trend eligibility

Each extraction carries `report_date` (`YYYY-MM-DD | null`), representing the collection/report date printed on the source report. It is distinct from upload and review timestamps. Validated observations without a report date remain reviewable but are omitted from historical trend data. This field is currently a proposed mock-model addition and requires contract-owner approval before live integration.
