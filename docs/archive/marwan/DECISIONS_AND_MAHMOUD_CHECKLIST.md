# Marwan: decisions and setup checklist for Mahmoud

Synthetic data only. Decision support only. Doctor review before anything patient-facing.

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

## Setup Mahmoud needs to do (Neon, Render, Vercel)

Neon (SQL Editor): run `db/migrations/006_lab_pipeline.sql`, then `007_lab_review.sql`, then
`008_lab_explanations.sql`, in that order. 008 now drops the empty legacy `lab_explanation_drafts` table that
005 created (different columns) and stops with a message if that table has rows. Check afterwards:

    SELECT column_name FROM information_schema.columns
    WHERE table_name = 'lab_explanation_drafts' ORDER BY ordinal_position;
    -- expect: text, sources, review_status, observation_fingerprint

A doctor account must exist in `users` (register only creates patients, migrations seed no users). Do not reuse
the public demo password `Clinic@2026`.

Render (gateway):
- Docker runtime (the Dockerfile installs tesseract-ocr, tesseract-ocr-ara, poppler-utils).
- Env: DATABASE_URL (with sslmode=require), MEDASSIST_STORAGE_MODE=postgres, MEDASSIST_WEBHOOK_KEY (>=24 chars),
  MEDASSIST_JWT_SECRET (>=32 chars, different from the webhook key), SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY,
  SUPABASE_STORAGE_BUCKET (bucket PRIVATE), GATEWAY_BASE_URL. Leave MEDASSIST_KNOWLEDGE_MODE unset.
- The gateway refuses to start with the public default secrets (this is intended).

Vercel (web + proxy):
- MEDASSIST_WEBHOOK_KEY = same value as Render. GATEWAY_API_URL = the Render URL.
- Remove VITE_API_KEY. Set VITE_API_BASE_URL to the Vercel site's own origin (an empty value falls back to
  http://localhost:8000). Redeploy (Vite bakes values in at build time).
- The proxy has a request body limit of about 4.5 MB, below the 15 MB upload box. Use small test files.

Switching F1-F9 to `real`: use the Dev Panel per browser for the first run. The defaults in
`endpoints.config.ts` are intentionally still `mock` until the live run is green.

## Test list after setup

Warm Render (/health); upload text PDF and scanned PNG; review (verify/correct/flag, two-tab version conflict);
trends (mixed units -> 409 UNIT_MISMATCH); logged-out -> 401; patient sees only own data; F6 generate ->
KNOWLEDGE_UNAVAILABLE; ids start with `docm_` (not `mdoc_` / `local_`); restart Render and confirm data and
original file survive.

Known risk: a document can stay in `processing` if Render restarts mid-run. Manual fix:

    UPDATE medical_documents SET status='failed', error_message='Processing was interrupted'
    WHERE status='processing' AND uploaded_at < now() - interval '10 minutes';
