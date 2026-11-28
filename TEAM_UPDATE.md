# MedAssist AI — Cloud & Integration Update

Our cloud stack is live (`$0`) and ready for team integration on `main`:

- **Frontend (Vercel):** `https://med-assist-ai-lilac.vercel.app` (`api/proxy.ts` attaches `X-MedAssist-Key` server-side — no API key in the browser).
- **Gateway API (Render):** `https://medassist-ai-r6es.onrender.com`
- **Database (Neon Postgres):** All 27 tables applied (`001`–`003`, `04_beshoy_symptoms_notes.sql`, `005_marwan_medical_records.sql`).
- **File & Audio Storage (Supabase):** Public bucket `medassist-files` (`https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/`).
- **n8n (Docker + Cloudflare Tunnel):** Connected to Render & Neon (`medassist-webhook-key`, `medassist-postgres`), **9 workflows active** (`5` core + `4` Beshoy).

---

## Updates Per Teammate

### Marwan (Files & Lab Results)
- **Endpoint IDs & Webhooks:** Use **`F1–F7`** (already registered in `src/core/api/endpoints.config.ts` and `gateway/routes/documents.py`) with paths `documents-upload`, `documents-list`, `documents-get`, `lab-analyze`, `lab-review-submit`, `lab-explain`, `lab-trends` (no `proposed-` prefix).
- **File Upload & Serving:** Upload via `POST /api/documents/upload` (`multipart/form-data`: `file`, `patient_id`, `category`, `title`) → stored in Supabase `medassist-files`. n8n downloads original bytes + `Content-Type` from `GET /api/files/{document_id}` (or `storage_url`).
- **Auth & `reviewer_id`:** `VITE_API_KEY` is removed from the browser; `reviewer_id` is read from the verified JWT session on `/api/approvals` and `F5` (`/api/labs/{document_id}/review`).
- **DB & Audit:** `005_marwan_medical_records.sql` (6 tables + `lab_validated_observations` + auto-sync trigger to `observations`) is applied in Neon. `POST /api/audit` is live with all 7 contract fields.
- **Next from you:** Rebase onto latest `main`, connect your UI to `F1–F7`, and open your PR (`docs/marwan/` + `n8n/`).

### Beshoy (Symptoms, Notes & Whisper STT)
- **Merged & Active:** `beshoy/symptoms-module` (`69fe836`) is merged into `main`, `04_beshoy_symptoms_notes.sql` is applied in Neon, `beshoyTranscribe` is installed in n8n, and your 4 non-OpenAI workflows (`symptoms-extract`, `symptoms-confirm`, `notes-generate`, `missing-info-detect`) are **active**.
- **Gateway Proxy:** `gateway/routes/clinical.py` and `gateway/routes/transcribe.py` now forward to your n8n webhooks in production.
- **Audio Base URL:** `MEDASSIST_AUDIO_BASE_URL` is set to `https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/audio/`. Use `POST /api/audio/upload` to upload recordings.
- **Next:** Add `medassist-openai` key in n8n to activate `transcribe`, and we'll wire a cloud LLM provider into `/api/llm`.

### Mazen, Nourhan & Karim
- `M1–M13` and `N1–N10` are proxied in `gateway/main.py` (`endpoints.config.ts` currently on `mock`). Tell me when your n8n workflows (or Python handlers from `mazen/`, `Medical-Knowledge`, `medassist-karim`) are ready to flip to `real`.

---

**Trusted Audio Base URL (للمجموعة):**
`https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/audio/`
(الرفع على `POST /api/audio/upload` بيرجع رابط `https://` دائم جاهز لـ `POST /api/transcribe`).
