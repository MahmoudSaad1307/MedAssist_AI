# Marwan: decisions and setup checklist for Mahmoud

Synthetic data only. Decision support only. Doctor review before anything patient-facing.
(Rewritten 2026-12-06: tables are now created by Alembic, so the old manual SQL steps are gone.)

## Decisions (by Marwan)

1. Patients DO see lab explanations in this release. The AI writes a draft from doctor-verified values and
   retrieved sources first; a doctor then approves, edits-and-approves or rejects it. A patient sees only an
   approved explanation (otherwise "waiting for doctor approval"). Stage D is in scope.
2. Admins become READ-ONLY for lab verification and explanation approval. The change is made in Stage G
   (today admins can still verify and approve).
3. Nourhan has no n8n. Retrieval for explanations will be built in Python (pgvector in Neon, embeddings via
   `/api/embed`) in Stage I. Until then `MEDASSIST_KNOWLEDGE_MODE` stays unset (off): explanations fail closed
   with 503 KNOWLEDGE_UNAVAILABLE and nothing is invented. Open question for Nourhan: who supplies and ingests
   the approved WHO/CDC/guideline documents.

## Database: nothing to run by hand

`render.yaml` runs `alembic upgrade head` on every deploy and the gateway re-checks it at start-up. The baseline
(`0001_baseline`) creates all lab tables, including `lab_explanation_drafts` in its final shape. The SQL files in
`db/migrations/006` to `008` are kept only as history: do NOT run them on the live database.

New for review: `gateway/migrations/versions/0006_lab_evidence_immutable.py`. The baseline did not carry over the
trigger from the old 007 that stops anyone changing the ORIGINAL extracted values (value, unit, range, source
excerpt, page, confidence). Review decisions live in `lab_result_review`, so the evidence row must stay read-only.
This revision adds the trigger again (BEFORE UPDATE only; retry deletes and re-inserts, which still works).
It runs on the next deploy for both the `public` and `sandbox` schemas. The test file
`gateway/tests/test_lab_evidence_migration.py` checks the revision chain and the column names without a database,
but nobody has run the migration on Postgres yet: please try it on `sandbox` first.

Question: was the Neon database empty before the first Alembic run? If an old table `lab_explanation_drafts`
from the manual 005 file already existed, the baseline kept it (CREATE TABLE IF NOT EXISTS) with the WRONG
columns. Check:

    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'lab_explanation_drafts' ORDER BY ordinal_position;
    -- expect: text, sources, review_status, observation_fingerprint (not summary_text / citations)

## Things Mahmoud needs to confirm or do

- Worker: `render.yaml` sets `MEDASSIST_JOB_MODE=procrastinate` and starts a separate worker service (paid on
  Render). Without a running worker, uploaded documents stay at "queued" and are never processed. On the free
  plan set `MEDASSIST_JOB_MODE=inline` on the gateway. Which one is live?
- The login page of the live site shows a generic server error (500). The Render log lines around a sign-in
  attempt should show the cause.
- A doctor account for the live site. The seed script refuses to create demo users in the production `public`
  schema, and the demo password is public in the repo, so do not use `Clinic@2026` there.
- Supabase bucket must be PRIVATE: the gateway reads files with the service key and no longer returns the
  public URL.
- Vercel: `MEDASSIST_WEBHOOK_KEY` equal to the Render value, `GATEWAY_API_URL` = the Render URL,
  `VITE_API_KEY` removed. The proxy has a request body limit of about 4.5 MB, below the 20 MB upload limit in
  the gateway, so use small test files (or an upload route that bypasses the proxy).
- Render needs the Docker runtime (the Dockerfile installs tesseract-ocr, tesseract-ocr-ara, poppler-utils).
- The full list of production settings the gateway insists on is in `gateway/core/startup_checks.py`
  (secrets, DATABASE_URL, storage mode, SUPABASE_*, CORS_ORIGINS, GATEWAY_BASE_URL, MAZEN_SERVICE_URL).

## Test list after setup

Warm Render (/health); sign in as a doctor; upload a text PDF and a scanned PNG; review (verify/correct/flag,
two-tab version conflict); trends (mixed units -> 409 UNIT_MISMATCH); logged-out -> 401; patient sees only own
data; F6 generate -> KNOWLEDGE_UNAVAILABLE; ids start with `docm_`; restart Render and confirm data and the
original file survive. After the 0006 deploy, try changing an extracted value directly in SQL on `sandbox`: it
must fail with "Extracted lab evidence is immutable".
