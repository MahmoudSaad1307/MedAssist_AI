# Beshoy's Contribution — Symptoms, Clinical Notes & Speech-to-Text

Owner: Beshoy · FR-03, FR-04, FR-07, MM-01

## Current delivery: database proposal for team review

This delivery completes repository inspection and proposes the database changes
for Mahmoud and Karim to review before workflow or gateway implementation. No
database migration has been applied. No existing teammate files were modified.

Included files:

- `db/migrations/04_beshoy_symptoms_notes.sql`: transactional, one-time migration.
- `beshoy/tests/migration_review.sql`: rollback-only PostgreSQL regression checks.
- `BESHOY_CONTRIBUTION.md`: inspection findings, storage proposal and integration notes.

## Repository findings

Read `HANDOFF_CONTEXT.md`, `api-contract.md` (changelog v0.2), the three existing
root migrations, `gateway/main.py`, clinical/transcription/approval routes and
repositories, Mazen's service layout and gateway client, and both contribution
documents. The requested `db/migrations/01_schema.sql` and `03_seed_demo.sql`
do not exist here. The actual baseline is `001_init.sql`, `002_python_backend.sql`
and `003_clinic_platform.sql`; these already contain synthetic seeds.
`mazen/sql/01_schema.sql` is a separate service schema with stand-in patient and
doctor tables, not the root database baseline.

`gateway/main.py` registers the clinical and transcription routers before its
explicit proxy routes. Mazen's M1–M13 routes call `forward_to_n8n(path, payload)`:
POST to `{N8N_BASE_URL}/webhook/{path}`, authenticated with `X-MedAssist-Key`,
passing through JSON and status. Beshoy's routes currently do not use that helper:

- `POST /api/transcribe`: exists in `gateway/routes/transcribe.py`. Validates basic
  inputs, then returns a fixed transcript/duration; does not fetch audio or use Whisper.
- `POST /api/symptoms/extract`: exists in `gateway/routes/clinical.py`. Deterministic
  demo extraction; no `visit_id` accepted. Returns `patient_id` and
  `follow_up_questions`, unlike the proposed `questions` shape. Invents demo severity/pattern.
- `POST /api/symptoms/confirm`: exists, returns 201. Accepts `confirmed_text`,
  `symptoms`, optional `vitals`; returns `status`, `safety`, `review_item_id`.
  Creates a clinic review item/possible alert rather than an `ai_analysis` row.
- `POST /api/notes/generate`: exists, returns 200. Accepts `raw_notes` rather than
  `rough_notes`, lacks doctor/visit IDs, and returns a demo `draft` with model metadata.
  Does not persist the proposed structured note.
- `POST /api/missing-info`: absent; missing-field heuristics are embedded in the
  demo extraction/note routes. No `missing-info-detect` proxy exists.

The four non-S6 endpoint shapes in the request are proposals: they are not yet
specified in `api-contract.md`. Mahmoud must add their agreed schemas before
implementation under the strict contract rule. Replace existing handlers when
integrating; registering duplicate paths would leave the earlier handlers active.

## Exact database proposal

There is no `ai_analysis` table or SQL `apply_review()` in this checkout. The
migration creates both instead of pretending they can be altered. It deliberately
fails if these objects already exist on a different branch; reconcile that branch's
DDL first. Run this migration once after 001–003, using a migration ledger or the
team's normal deployment process.

`ai_analysis` columns:

- `analysis_id TEXT` primary key, caller-generated `ana_...` string.
- `patient_id TEXT NOT NULL`, `visit_id TEXT NULL`, `doctor_id TEXT NULL`, with
  foreign keys to the existing tables. Clinical notes require visit and doctor IDs.
  A trigger checks that visit, patient and supplied doctor belong together.
- `kind TEXT NOT NULL`: `symptom_report` or `clinical_note`.
- `language TEXT NOT NULL`: `ar` or `en`.
- `raw_text TEXT NOT NULL`: corrected symptom source or original doctor dictation.
- `result JSONB NOT NULL`: object containing only `{confirmed_symptoms: [...]}`
  for symptom reports, or `{complaint, history, vitals, assessment, plan}` for notes.
  Note fields are strings, including the agreed missing-information marker.
- `flagged BOOLEAN NOT NULL DEFAULT FALSE`: review signal, never a diagnosis.
- `model TEXT NULL`, `prompt_version TEXT NULL`: provenance.
- `review_status TEXT NOT NULL DEFAULT 'pending'`: pending/approved/rejected.
- `reviewed_by TEXT NULL`: doctor FK; `reviewed_at TIMESTAMPTZ NULL`;
  `reject_reason TEXT NULL`; `created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()`.
- Patient/time and pending-review indexes support record lookup and the review queue.

`visits` gains nullable `chief_complaint TEXT` and `clinical_notes JSONB` (object).
Existing rows remain unchanged, including summary content and summary approval fields.

`approvals.entity_type` is already unrestricted TEXT and already accepts both kinds.
The existing unique `(entity_type, entity_id)` index remains in force; no allowed-value
constraint is replaced. A new `apply_review()` trigger handles only the two new kinds:

1. Lock the target draft; require an existing doctor and a still-pending target.
2. Apply optional `edited_fields` as a shallow patch of `result` only. IDs, language,
   raw source and review state cannot be edited through this patch.
3. For approval, validate the final note's five string fields or symptom array.
4. For clinical notes, lock the matching visit and require its assigned doctor as
   reviewer, then copy approved complaint/structured note into the two new columns.
   Approved symptom reports remain separate records and do not overwrite visits.
5. For rejection, require a reason, mark the draft rejected, and leave visits untouched.
6. Persist review metadata in the same transaction as the approval. Reject repeat
   decisions; unrelated approval entity kinds retain existing behavior.

The migration stores timestamps as TIMESTAMPTZ. Gateway serialization must produce
the contract's ISO 8601 `+02:00`; storage does not impose a display offset.

## Integration decisions for Mahmoud and Karim

- Confirm this baseline versus the missing `01_schema.sql` branch and agree whether
  this function should be folded into Karim's future shared approval implementation.
- Confirm that only the visit's assigned doctor may publish clinical notes; define
  the policy for visit-less symptom reports and delegated reviewers.
- Authenticate reviewer identity in the gateway. A doctor FK checks existence,
  not the caller's identity. Grant workflow DB roles only necessary privileges;
  this proposal does not grant roles or make the review function SECURITY DEFINER.
- S4's PostgreSQL path already inserts approvals, so this trigger participates in
  that transaction. Its memory fallback does not execute SQL triggers. Add explicit
  new-kind handling and translate SQL errors to `ENTITY_NOT_FOUND` (404),
  `ALREADY_REVIEWED` (409), or `INVALID_INPUT` (400); currently SQL errors become a
  generic database failure. Do not claim end-to-end approval integration yet.
- Patient reads must filter `review_status = 'approved'`. Draft/pending is the
  database representation of API `status: 'draft'`; never store a fourth review state.
- The existing `alerts` table from 003 supports doctor-directed urgent flags. No
  changes are proposed here; agree routing for visit-less reports before implementation.
- `/api/llm` currently uses `gateway/clients/ollama_client.py` and Compose configures
  Ollama. Mahmoud must provide/configure a cloud-backed S2 for the requested architecture.
  This delivery neither runs nor installs local models and makes no AI calls.
- Preserve existing summaries and other teammates' service schemas. No modification
  to `mazen/`, existing migrations, gateway handlers, or the contract is included.

## Verification and deployment

Docker's engine is unavailable on this machine, `psql` is absent, and Python lacks
the PostgreSQL driver/test packages. SQL execution has therefore **not been verified**.
The included regression script covers draft isolation, cross-patient rejection,
invalid edited notes, approved edits, duplicate decisions, rejection reasons,
and existing entity-kind compatibility, using only synthetic seeded IDs.

After team approval, use an isolated PostgreSQL database, apply 001–003 followed by
04 with `psql -v ON_ERROR_STOP=1`, then run:

```powershell
psql -v ON_ERROR_STOP=1 -d <disposable_database> -f beshoy/tests/migration_review.sql
```

The test rolls back its records. Do not run it against patient data. Review concurrent
review transactions and API error mapping during integration. Once committed, the
migration is not a reversible toggle: rolling it back would discard new clinical
records. Prefer a forward fix; do not drop populated tables to undo a deployment.

**Fresh database behavior:** Compose mounts all of `db/migrations/` into PostgreSQL's
initialization directory, so 04 will execute automatically on a fresh volume. Existing
volumes will not auto-apply it. Review the proposal before initializing the stack;
do not start the full Compose stack for this task because it includes Ollama.

## Deferred until database/contract approval

Five Header Auth n8n workflows; cloud Whisper transcription and audio cleanup;
cloud S2 calls with schema validation and bounded repair; bilingual prompts;
deterministic urgent/missing-field rules; audit integration; and replacing the
four demo handlers plus adding `/api/missing-info` using Mazen's proxy pattern.
