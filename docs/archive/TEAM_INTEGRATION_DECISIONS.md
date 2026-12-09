# MedAssist AI — Team Integration & Cloud Status (Updated)

A clear summary of what is **now live and implemented** across **Mahmoud (Cloud/Gateway)**, **Beshoy (Symptoms, Notes & Whisper STT)**, **Marwan (Files & Labs)**, and **Supabase Storage**, plus the exact remaining items and ready-to-send updates for your teammates.

---

## 1. Where Your Project Stands Today (Live Stack — $0)

| Layer | Where it runs | Current Status |
|---|---|---|
| **Frontend** | **Vercel** (`VITE_API_BASE_URL=/`) | **Live.** `api/proxy.ts` (`bodyParser: false`) + `vercel.json` forward JSON and `multipart/form-data` uploads with `X-MedAssist-Key` attached privately on the server (no API key in browser). |
| **Gateway API** | **Render** (`https://medassist-ai-r6es.onrender.com`) | **Live.** FastAPI (`gateway/main.py`) with Neon Postgres persistence, JWT `reviewer_id` enforcement, `F1–F7` routes (`gateway/routes/documents.py`), and Beshoy n8n webhook proxies (`clinical.py`, `transcribe.py`). |
| **Database** | **Neon PostgreSQL** (`neondb`) | **Live (27 tables applied).** `001`–`003`, Beshoy's `04_beshoy_symptoms_notes.sql` (`ai_analysis`), and Marwan's `005_marwan_medical_records.sql` (6 tables + `lab_validated_observations` + `observations` sync trigger) are all applied. |
| **File & Audio Storage** | **Supabase Storage** (`bpmpawrznrqpliivnqmo` / `medassist-files`) | **Live.** Public bucket configured with `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `SUPABASE_STORAGE_BUCKET=medassist-files` on Render (`gateway/clients/storage_client.py`). |
| **n8n Workflows** | **Docker (`medassist-n8n`) + Cloudflare Tunnel** | **Live.** Running on `:5678`, exposed at `https://defense-pete-hypothesis-bangkok.trycloudflare.com`, set as `N8N_BASE_URL` on Render. `medassist-webhook-key` + `medassist-postgres` tested & bound. **9 workflows active** (`5` Mahmoud + `4` Beshoy); `beshoyTranscribe` custom node installed; `transcribe` workflow ready (inactive pending OpenAI key). |
| **AI / LLM (`/api/llm`)** | *Fallback mode (`AI_MODE=auto`)* | Local Ollama is not hosted in the cloud; `/api/llm` runs deterministic fallback until wired to a cloud LLM provider (Gemini / Groq). |

---

## 2. Decisions Taken & Implemented

### Decision 1: Supabase Storage for Permanent Files & Audio — **Done**
- Created the public **`medassist-files`** bucket in Supabase (`https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/...`).
- Implemented `POST /api/documents/upload` (`F1`), `GET /api/files/{document_id}` (serves original bytes + `Content-Type` header), and `POST /api/audio/upload` in `gateway/routes/documents.py`.
- Configured `MEDASSIST_AUDIO_BASE_URL` on `medassist-n8n` to `https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/audio/`.

### Decision 2: API Key Privacy & JWT `reviewer_id` — **Done**
- **API Key:** Never exposed to the browser; `api/proxy.ts` injects `X-MedAssist-Key` server-side.
- **`reviewer_id`:** `POST /api/approvals` (`gateway/routes/approvals.py`) and `POST /api/labs/{document_id}/review` (`F5`) now derive `reviewer_id` from the verified JWT session (`request.state.user` via `require_roles`), falling back to request body only for internal `X-MedAssist-Key` calls.

### Decision 3: Marwan's `F1–F7` Contract & `observations` Bridge — **Backend Ready**
- Assigned **`F1–F7`** in `src/core/api/endpoints.config.ts` and `gateway/routes/documents.py` (dropping `proposed-` from webhook names: `documents-upload`, `documents-list`, `documents-get`, `lab-analyze`, `lab-review-submit`, `lab-explain`, `lab-trends`).
- Applied `db/migrations/005_marwan_medical_records.sql` in Neon (no table collisions; includes `sync_lab_decision_to_observations` trigger syncing validated results into `observations` with `source='lab_extraction'`).
- `POST /api/audit` (`gateway/routes/audit.py`) is live and persists all 7 contract fields to `audit_log`.

### Decision 4: Protect `main` — Rebase Required for Marwan — **Pending Marwan's PR**
- Marwan's `docs/marwan/` and `n8n/` workflows are not pushed to GitHub yet (`origin/marwan-files-lab` is still at the earlier merged commit `5cc3b25`). He must rebase onto latest `main` before opening his PR.

### Decision 5: Full n8n Path for Beshoy's Symptoms, Notes & STT — **Done**
- Merged `origin/beshoy/symptoms-module` (`69fe836`) into `main`.
- Updated `gateway/routes/clinical.py` (`symptoms/extract`, `symptoms/confirm`, `notes/generate`, `missing-info`) and `gateway/routes/transcribe.py` to forward to Beshoy's active n8n webhooks when `N8N_BASE_URL` is configured (keeping `MEDASSIST_AI_MODE=local` for unit tests).
- Installed `beshoy/n8n-nodes-medassist` persistently in `medassist_n8ndata` and activated Beshoy's 4 non-OpenAI workflows in n8n.

---

## 3. What Is Still Remaining

1. **Test Register & Login Live:** Once Render finishes deploying `656cfb6` (which fixed the `pat_004` ID collision in `create_patient`), verify `https://med-assist-ai-lilac.vercel.app/register`.
2. **OpenAI Key for Whisper (`transcribe`):** When you have an OpenAI API key, add credential `medassist-openai` in n8n (`http://localhost:5678`) and toggle the `transcribe` workflow **Active**.
3. **Marwan's PR & Workflows:** Once Marwan rebases on `main` and pushes his PR (`docs/marwan/` + `n8n/`), review `SHARED_CHANGES_APPLIED.md`, import his 3 workflows into n8n, connect his UI to `F1–F7`, and flip `F1–F7` from `'mock'` to `'real'` in `src/core/api/endpoints.config.ts`.
4. **Cloud LLM (`/api/llm`):** Add Gemini (`GEMINI_API_KEY`) or Groq fallback in `gateway/clients/ollama_client.py` when you want live AI completions instead of fallback output.
5. **Mazen (`M1–M13`) & Nourhan (`N1–N10`):** Decide whether to import their n8n workflows or integrate their Python services (`mazen/`, `origin/Medical-Knowledge`) and flip their endpoints to `'real'`.
6. **Note on Quick Tunnel:** If `medassist-cloudflared` is ever recreated, check its logs for the new `*.trycloudflare.com` URL and update `N8N_BASE_URL` on Render.

---

## 4. Updated Ready-to-Send Messages

### To Marwan
> All backend pieces for Files & Labs are now live on `main` and Neon:
> 1. **Upload & Serving:** Use `F1` (`POST /api/documents/upload`, `multipart/form-data` with `file`, `patient_id`, `category`, `title`). Files are stored permanently in Supabase Storage (`medassist-files`), and n8n can download the original file with its `Content-Type` from `GET /api/files/{document_id}` (or directly from `storage_url`).
> 2. **Auth & `reviewer_id`:** `VITE_API_KEY` is already removed from the browser (handled server-side by `api/proxy.ts`). `reviewer_id` is now extracted from the verified JWT session on both `/api/approvals` and `F5` (`POST /api/labs/{document_id}/review`).
> 3. **Contract IDs & Webhooks:** Your endpoints are registered as **`F1–F7`** in `src/core/api/endpoints.config.ts` and `gateway/routes/documents.py` using `documents-upload`, `documents-list`, `documents-get`, `lab-analyze`, `lab-review-submit`, `lab-explain`, `lab-trends`.
> 4. **DB Tables & `/api/audit`:** All 6 tables + `lab_validated_observations` + auto-sync trigger into `observations` are already applied in Neon (`db/migrations/005_marwan_medical_records.sql`), and `POST /api/audit` is live with all 7 contract fields.
> 5. **Next step for you:** Rebase your branch onto latest `main`, connect your UI calls to `F1–F7`, and open your PR so I can review `SHARED_CHANGES_APPLIED.md` and import your 3 n8n workflows.

### To the Group (Arabic — Trusted Audio Base URL)
> تم تجهيز الـ **Supabase Storage Bucket** (`medassist-files`) وربطه بالـ Gateway والـ n8n:
> - **Trusted Audio Base URL (`MEDASSIST_AUDIO_BASE_URL`):**
>   `https://bpmpawrznrqpliivnqmo.supabase.co/storage/v1/object/public/medassist-files/audio/`
> - لرفع تسجيلات صوت المرضى للـ Whisper: ابعت الملف `multipart/form-data` على `POST /api/audio/upload` وهيرجع لك رابط `https://` دائم من Supabase تقدر تبعته مباشرة لـ `POST /api/transcribe`.

### To Beshoy
> Your branch `beshoy/symptoms-module` (`69fe836`) is now merged into `main`, `db/migrations/04_beshoy_symptoms_notes.sql` is applied in Neon, `beshoyTranscribe` is installed in n8n, and your 4 non-OpenAI workflows (`symptoms-extract`, `symptoms-confirm`, `notes-generate`, `missing-info-detect`) are **active** and connected to Neon + the live Render Gateway (`https://medassist-ai-r6es.onrender.com`). `gateway/routes/clinical.py` and `gateway/routes/transcribe.py` now proxy to your n8n webhooks in production, and `MEDASSIST_AUDIO_BASE_URL` is configured on Supabase Storage. Once we add an OpenAI key (`medassist-openai`) in n8n, we'll activate `transcribe` too.
