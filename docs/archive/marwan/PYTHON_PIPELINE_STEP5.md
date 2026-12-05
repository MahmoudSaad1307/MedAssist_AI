# Step 5: F6 lab explanations (backend), status: WRITTEN, NOT RUN

Synthetic data only. Decision support only. Doctor review before anything patient-facing.

## Decisions taken

1. Retrieval: option C. Everything runs behind `gateway/clients/knowledge_client.py`. Default mode is `off`
   (`MEDASSIST_KNOWLEDGE_MODE`), so production returns 503 `KNOWLEDGE_UNAVAILABLE` and writes nothing.
   Tests install a double with `knowledge_client.set_search_override(...)`. When Nourhan's retrieval is ready,
   add one branch in `search()`; nothing else changes.
2. `edit`: approves in ONE step (edit text, then approve), same convention as S4. No extra state.

## Proposed endpoints (NOT in api-contract.md, need team approval)

| Method and path | Who | Result |
|---|---|---|
| `POST /api/labs/{document_id}/explain` `{patient_id, language}` | doctor, admin (signed in) | draft (pending). Same draft returned if nothing changed |
| `GET /api/labs/{document_id}/explanation?patient_id=&language=` | patient (own), doctor, admin | explanation or `null`. Patient: 403 `CONTENT_NOT_APPROVED` until approved |
| `POST /api/lab-explanations/{explanation_id}/decision` `{decision: approve/edit/reject, reason?, edited_text?}` | doctor, admin (signed in) | `{explanation}` |

New error codes: `KNOWLEDGE_UNAVAILABLE` 503, `NO_SOURCES_FOUND` 422, `NO_VALIDATED_RESULTS` 409,
`CONTENT_NOT_APPROVED` 403, `EXPLANATION_STALE` 409, `EXPLANATION_NOT_FOUND` 404. Existing: `ALREADY_REVIEWED`, `AI_INVALID_OUTPUT`.

## Safety rules enforced in code

- Input is doctor-verified observations of that document only (`select_validated_observations`).
- Knowledge is searched by test name only. Values and patient data never leave the gateway.
- The model may cite only retrieved chunk ids, and may only write numbers found in the verified values or the
  cited passages. Otherwise 502 and nothing is stored.
- Sources without document, title, organization, topic and integer year are dropped. `page` and `url` become `null`.
- Tests with no passages are left out of the draft. If none have passages: 422.
- Approval is stored in `lab_explanation_drafts` and in the shared `approvals` table (`entity_type=lab_explanation`),
  in one transaction. Reviewer comes from the JWT only. A bare service key gets 403.
- Staleness: each draft stores a fingerprint of the document's verified values. If a value is later corrected,
  flagged or un-verified, a patient no longer sees the old approval and a stale pending draft cannot be approved.

## Files

New: `gateway/clients/knowledge_client.py`, `gateway/services/medical_records/explanations.py`,
`gateway/services/medical_records/explanation_repository.py`, `gateway/routes/lab_explanations.py`,
`db/migrations/008_lab_explanations.sql`, `gateway/tests/test_medical_explanations.py`.
Changed: `gateway/routes/documents.py` (old n8n-forward F6 route removed), `gateway/main.py` (router registered).

## Frontend F6 wiring (done, not run)

- `medical-records.http.ts`: `getExplanation` (now takes `language`), `generateExplanation` (120 s timeout, the model
  runs locally) and `decideExplanation` call the three proposed endpoints. Responses are validated with Zod and a
  draft without sources is refused. Network failure becomes 503, so no mock explanation can appear for real data.
- `medical-records.service.ts`: all three calls use the existing registry id `F6` (no new ids). F6 must be
  switched to `real` together with F1-F5 and F7-F9.
- `LabReportExplainerPage.tsx`: uses the active patient (was hard-coded to the demo patient), passes the UI
  language, and shows generation errors such as `KNOWLEDGE_UNAVAILABLE` and a stale-draft message.
- `errors.json` (en and ar): added `KNOWLEDGE_UNAVAILABLE`, `NO_VALIDATED_RESULTS`, `EXPLANATION_STALE`,
  `EXPLANATION_NOT_FOUND`, `UNIT_MISMATCH`.
- Tests: the old "F6 stays unreachable" test was replaced by F6 adapter tests in `medical-records.http.test.ts`.

## Cleanups (written, not run)

- Removed the unreachable `_submit_legacy_review` and its `LabReviewItem` / `LabReviewSubmitRequest` models from
  `documents.py`. The old batch body was already rejected with 400.
- A failed mirror into `observations` after a review is now logged (result id and error class only, no values or
  exception text) instead of being swallowed. Test added in `test_medical_review.py`.
- Still open: the `lab_validated_observations` view (migration 005) reads only the old `lab_review_decisions` table.
  Nothing in the gateway reads that view, so it is harmless but misleading. Dropping it needs a new migration
  and a team decision.

## Not done yet

- The `edit` decision in the UI. The backend supports it; the card's edit button is still disabled
  (`explainer.editContractUnavailable`). Enabling it needs the request type, mock, card and i18n strings.
- A patient-facing screen that reads an approved explanation (`audience="patient"` card exists, no page uses it).
- Real retrieval (Nourhan) and migration 008 on Neon.
- `CONTENT_NOT_APPROVED` text in `errors.json` still says "educational content" (shared with Nourhan's feature).

## Run first

```powershell
py -m pytest gateway/tests -q
npx tsc -b
npx vitest run
```
Also check that no existing test or caller still expects the old n8n-forward `/api/labs/{id}/explain`.
