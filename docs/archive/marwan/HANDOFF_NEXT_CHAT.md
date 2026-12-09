# Marwan handoff: Files & Lab Results (Python gateway)

Written 2026-12-04 at the end of a long session. Read this first, then continue at "Next steps".
Synthetic data only. Decision support only. Doctor review before anything patient-facing.

## Where things are

Repo: `D:\coding\MedAssist_AI`. n8n was replaced by Python in the gateway (`gateway/`).
Earlier docs: `docs/marwan/` (gap analysis, PYTHON_PIPELINE_STEP2.md, PYTHON_PIPELINE_STEP3.md),
`MARWAN_CONTRIBUTION.md`, `TEAM_INTEGRATION_DECISIONS.md`, the old n8n design in `n8n/workflows/`.

## Done and verified green (pytest 70+ pass, tsc clean, vitest 141 pass at last run)

- Step 1 logic port: `gateway/services/medical_records/lab_logic.py`
- Step 2 pipeline: upload (F1), list/get (F2/F3), analyze/retry (F4), OCR/text extraction, rule parser + LLM fallback
- Step 3 review (F5): verify / correct / flag, version check, uncertainty acknowledgement, plausibility check,
  reviewer from JWT only. The deprecated batch body is no longer accepted (400). Tests: `test_medical_review.py`.
- Frontend wiring for F4, F5, F8 (adapter `medical-records.http.ts`, `.gateway.ts`, `.service.ts`), fail-closed 503.

## Written but NOT yet run by the user (run these first)

Step 4, trends and validated observations:
- `GET /api/patients/{id}/lab-observations` (F9, proposed) and `GET /api/patients/{id}/lab-trends?test=KEY` (F7)
- Only `select_validated_observations()` output is returned; mixed units give 409 `UNIT_MISMATCH` (new code)
- A patient may read only their own data
- Files: `gateway/routes/documents.py`, `repository.py` (`list_patient_extractions`), `test_medical_trends.py`,
  frontend F7/F9 in `medical-records.http.ts`/`.gateway.ts`/`.service.ts`, `endpoints.config.ts` (F8, F9), `DevPanel.tsx`

```powershell
py -m pytest gateway/tests -q
npx tsc -b
npx vitest run
```

Also check: does anything else call `/api/patients/{id}/lab-trends`? The old response was `{patient_id, observations}`.

## Next steps, in order

1. Confirm the three commands above are green; fix anything in step 4.
2. Step 5, explanations (F6). Findings:
   - Nourhan's knowledge search (N1) exists only as an n8n forward (`/api/knowledge/search` in `main.py`).
     No Python retrieval, no knowledge or vector tables in migrations 001-007. Render has no `N8N_BASE_URL`.
     N1 request: `{query<=500, language ar|en, filters{organization,topic,year_from}, top_k 1-10}`;
     response: `{query, answerable, message, results[{chunk_id,text,score,relevance_label,source{document_id,title,organization,year,page?,topic,url?}}], total}`.
   - S4 `/api/approvals` (`StoreRepository.record_approval`) only updates `patient_summary`. In memory it returns 200 for any
     other entity type and updates nothing. Do not use it as the lab-explanation gate by itself.
   - Plan: `knowledge_client.search(test_name, language)` adapter (query = test name only, never values/patient data);
     migration 008 `lab_explanation_drafts`; background generation via `/api/llm` from verified observations only;
     strict check that text uses only retrieved passages and cited sources were retrieved; 422 `NO_SOURCES_FOUND`
     if nothing found (never write from model knowledge); own approve/edit/reject route that updates the draft and
     writes an `approvals` row (`entity_type=lab_explanation`); patients get 403 `CONTENT_NOT_APPROVED` until approved;
     normalise source `page`/`url` to `null` for the strict frontend `SourceSchema`.
   - Open decisions for the user: retrieval from (A) Nourhan's n8n via `N8N_BASE_URL`, (B) Python + pgvector in Neon,
     or (C) build behind the adapter with a test double and keep retrieval off in production. Recommended: C now, A or B later.
     Also: should `edit` approve in one step (S4 convention) or save and stay pending (old n8n README)?
3. Then: remove the unreachable `_submit_legacy_review` function and its models from `documents.py`.
4. Frontend: use F6 in the explainer page; add Arabic text for `UNIT_MISMATCH` in `errors.json` (shared file).

## Known risks still open (not fixed)

- `api/proxy.ts` adds `X-MedAssist-Key` to every request, so a logged-out visitor is treated as a "service" caller on
  routes that accept it (documents, files, extractions, F7/F9 scope checks only apply to signed-in patients).
  Document routes used by people should require a signed-in user, with patient ownership checks.
- `MEDASSIST_WEBHOOK_KEY` and `MEDASSIST_JWT_SECRET` fall back to the public default `dev_local_gateway_key_secret_123`.
  Confirm Render has private values (otherwise doctor tokens can be forged).
- `sync_observation` failures in the F5 route are swallowed silently; log without PHI.
- `lab_validated_observations` view (migration 005) reads only the old `lab_review_decisions` table.
- F2 returns `{documents}` not `{items,total}`; F3 uses `NOT_FOUND` while F4 uses `DOCUMENT_NOT_FOUND`.
- Upload reads the whole file before the size check; response includes `storage_url`.
- Admins can verify lab values; the assignment says doctors do (decision needed).
- Neon: apply migrations 006 and 007 (and 008 later). Render needs tesseract-ocr, tesseract-ocr-ara, poppler-utils.
- Switch F1-F5, F7, F8, F9 to `real` together (F6 stays mock until built).
