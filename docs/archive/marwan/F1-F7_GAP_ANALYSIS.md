# F1–F7 gap analysis — Marwan: Files & Lab Results

Written from a read-through of `gateway/routes/documents.py` and `db/migrations/005_marwan_medical_records.sql` on `main`.
Nothing here was run against a database; the SQL repro in section 1 should be executed on a disposable database to confirm.

## What is wired now

| Endpoint | UI method | State |
|---|---|---|
| F1 `POST /api/documents/upload` | `uploadDocument` | Real (multipart via XMLHttpRequest, real progress, cancel). Active only when F1 is set to `real`. |
| F2 `GET /api/documents` | `listDocuments` | Real. The gateway returns `{documents}` (max 100, no paging); the UI adapter pages and sorts on the client. |
| F3 `GET /api/documents/{id}` | `getDocument` | Real. |
| `GET /api/files/{id}` | original-file viewer | Real when F3 is `real`. Uses the authenticated route, never the public `storage_url`. |
| F4, F5, F6, F7 | extractions, review, explanation, trends | Still mock. See below. |

All endpoints default to `mock` in `endpoints.config.ts`. Flip one at a time in the Dev Panel.
Network failures on F1–F3 are converted to an explicit 503, because `executeApiCall` silently falls back to mock data on status 0.

## 1. Safety problems in the current migration / gateway (for Mahmoud)

1. **A validated-then-flagged value stays visible as validated.**
   `sync_lab_decision_to_observations()` returns early on `flagged` and never removes the earlier `observations` row.
   `lab_validated_observations` joins every `validated` decision and ignores later ones.
   Result: F7, the timeline and the patient page keep showing a value a doctor later flagged.
   Repro on a disposable database (replace the placeholders with one patient / document / result):

   ```sql
   INSERT INTO lab_review_decisions(decision_id,document_id,result_id,patient_id,decision,verified_value,reviewer_id)
   VALUES ('t1','<doc>','<res>','<pat>','validated',13.8,'doc_003');
   INSERT INTO lab_review_decisions(decision_id,document_id,result_id,patient_id,decision,reviewer_id)
   VALUES ('t2','<doc>','<res>','<pat>','flagged','doc_003');
   SELECT * FROM observations WHERE observation_id='<res>';
   SELECT * FROM lab_validated_observations WHERE observation_id='<res>';
   ```

   Expected: 0 rows from both queries. Current code should return 1 row each.
   Suggested fix: make the view use the latest decision per result (`DISTINCT ON (result_id) ... ORDER BY result_id, decided_at DESC`, then keep only `validated`),
   and on a `flagged` decision run `DELETE FROM observations WHERE observation_id = NEW.result_id AND source = 'lab_extraction'`.

2. **Unit and range corrections are silently dropped.**
   `LabReviewItem` accepts `test_name`, `unit`, `ref_min`, `ref_max`, `observed_at`, but the Postgres `INSERT` in F5 stores only `verified_value` and `reason`.
   A doctor can correct a mis-extracted unit or range, see success, and nothing is saved.
   The original extraction columns must stay immutable; corrected values need their own columns on `lab_review_decisions`.

3. **No data to build the review safety rules on.**
   - No `confidence` column, so "uncertain extractions need an explicit acknowledgement" cannot be enforced server-side.
   - No version column, so two reviewers can overwrite each other (the UI expects a 409 on a stale version).
   - `validate` and `edit` both become `validated`; "verified unchanged" and "corrected" cannot be told apart for the audit log.
   - F5 writes one `lab_review_submitted` audit event per submission. Karim asked for per-value events (`lab_value_verified`, `lab_value_corrected`, `lab_value_flagged`), ids only.

## 2. Contract differences between the UI and the gateway

| Area | UI expects | Gateway has |
|---|---|---|
| F2 list | `{items, total}` with paging | `{documents: [...]}`, capped at 100 |
| F5 review | `verify` / `correct` / `flag`, `expected_version`, full extraction back | `validate` / `edit` / `flag`, no version, returns `{document_id, reviewer_id, synced_observations, decided_at}` |
| F7 trends | canonical test key, consistent units, validated only | raw `observations` rows for the patient |
| Read extractions for a document | needed by the review page | **no endpoint** |
| Retry a failed document | needed by the detail page | **no endpoint** (F4 is "start analysis", not retry) |
| Read an explanation and its review status | needed by the explainer | **no endpoint** |
| Value spelling | `clinical_history`, `needs_review` | `clinical-history`, `needs-review` (mapped in the adapter) |
| Error codes | `DOCUMENT_NOT_FOUND` | F3 returns `NOT_FOUND`; the file route returns `FILE_NOT_FOUND` |

F4 and F6 always forward to n8n. F1, F2, F3, F5 and F7 forward when `should_proxy_to_n8n()` is true.
The gateway calls these n8n webhook names: `documents-upload`, `documents-list`, `documents-get`, `lab-analyze`, `lab-review-submit`, `lab-explain`, `lab-trends`.
The n8n package in `n8n/` exposes eleven different `proposed-*` paths with different request shapes, and none of its workflows is imported in the live n8n yet.
Until the names and payloads are aligned, F4 and F6 fail in production.

## 3. Explanation storage (Karim)

Karim's S4 approves rows in a new table `lab_explanations` (`05_lab_explanations.sql`), not in `ai_analysis` and not in `lab_explanation_drafts` from migration 005.
Row shape: `explanation_id`, `patient_id`, `document_id`, `summary_text`, `sections` (one `{observation_id, text}` per test), `observation_ids`, `model`, `prompt_version`, `review_status`, `reviewed_by`, `reviewed_at`, `review_reason`.

Consequences for this feature:

- The UI `Explanation` model is one `text` field; it must become summary + per-test sections.
- Doctor edits are limited to the keys `summary` and `test:<observation_id>`.
- `reject` needs a reason; `approve` is blocked when `observation_ids` is empty.
- The n8n `lab-explainer` workflow must write `lab_explanations` and must never set `review_status`, `reviewed_by` or `reviewed_at`.
- Open questions sent to Karim: add `language` and a `sources` column (citations must stay with the text), and how a flag on a result that was never validated links to a patient in the audit log.

## 4. Other blockers

- **Nourhan's knowledge base has no lab-test documents.** Every explanation returns `NO_SOURCES_FOUND` until reference documents for the chosen tests are loaded and licence-checked.
- **n8n has never run this package.** Import, Postgres, Docker, Postman and the end-to-end smoke test are all untested (see `n8n/N8N_REPORT.md`).
- **Accuracy report** measures OCR plus the deterministic mock LLM only. A run against the real gateway / Ollama is still needed.
- **Patient scope:** the screens read the patient from `?patient=<id>`, then the signed-in user, then the mock demo patient. Real documents need a real patient id (the table has a foreign key to `patients`).

## 5. Suggested order

1. Mahmoud fixes section 1 and agrees the missing endpoints and F5/F7 shapes in section 2.
2. Karim merges `05_lab_explanations.sql` and adds `language` / `sources`.
3. Align the n8n webhook names and payloads with the gateway, then import and test the workflows.
4. Wire F4 to F7 in the UI against the agreed shapes, and move the explanation model to summary + sections.
5. Nourhan loads lab reference documents.
6. Re-run the accuracy report against the real model.
