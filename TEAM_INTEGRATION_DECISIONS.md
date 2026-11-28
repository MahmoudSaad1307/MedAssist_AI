# MedAssist AI — Team Integration & Cloud Decisions Guide

A simple summary of what is happening right now across **Mahmoud (Cloud/Gateway)**, **Marwan (Files & Labs)**, **Beshoy (Symptoms, Notes & Whisper STT)**, and the **Audio URL** question—plus the exact decisions you should take and what to send back to each teammate.

---

## 1. Where Your Project Stands Today (The Big Picture)

You already have the core web platform running live in the cloud for **$0**:

| Layer | Where it runs | Status |
|---|---|---|
| **Frontend** | **Vercel** (`VITE_API_BASE_URL=/`) | Live. Uses `api/proxy.ts` + `vercel.json` so **no API key is exposed in the browser**. |
| **Gateway API** | **Render** (`https://medassist-ai-r6es.onrender.com`) | Live. FastAPI (`gateway/main.py`) with JWT auth + `X-MedAssist-Key`. |
| **Database** | **Neon PostgreSQL** (`001`–`003` migrations) | Live. Users, login/signup, patients, and audit logs persist in Postgres. |
| **n8n Workflows** | **Docker (`medassist-n8n`) + Cloudflare Tunnel** | Running locally on `:5678` and exposed over HTTPS at `https://genome-else-margin-wait.trycloudflare.com` (5 workflows from `n8n-workflows/` imported; set `N8N_BASE_URL` on Render to this tunnel URL). |
| **File & Audio Storage** | *Ephemeral local folder* (`gateway/audio_store`) | Render's free disk resets on sleep/restart. No permanent upload storage for PDFs/images/voice recordings yet. |
| **AI / LLM (`/api/llm`)** | *Fallback mode (`AI_MODE=auto`)* | Local Ollama (`qwen2.5:7b`) is not in the cloud yet, so `/api/llm` returns deterministic fallback responses unless wired to a cloud LLM API. |

---

## 2. Plain-English Explanation of What Your Teammates Are Asking

### A. What Marwan sent you (Files & Lab Results)
Marwan built the **UI + 3 n8n workflows + SQL schema** for uploading medical documents, reviewing extracted lab values side-by-side with the original document, and showing visual lab explanations. Everything on his machine currently uses **mock data**, and his branch/docs (`docs/marwan/...`) are **not merged into `main` yet**.

He is asking you for **6 decisions** so he can connect his UI & workflows to your Gateway:
1. **How does file upload work, and how does n8n download the original file?**
2. **Who sets `reviewer_id` (body vs. login session), and is `VITE_API_KEY` exposed in the browser?**
3. **What real Endpoint IDs and Webhook paths should he use instead of `"proposed-"`?**
4. **Do his 6 new DB tables collide with your existing tables?**
5. **Is `POST /api/audit` live and accepting his 7 fields?**
6. **Can you review/approve his edits to shared frontend files (`SHARED_CHANGES_APPLIED.md`)?**

### B. What the Arabic message is asking (Trusted Audio Base URL)
Whoever is configuring the `transcribe` node in n8n (Beshoy/Mazen) needs a **Trusted Audio Base URL** (`MEDASSIST_AUDIO_BASE_URL`)—meaning the HTTPS base link where patient voice recordings are stored so n8n can download the audio file and send it to OpenAI Whisper.
- Right now, your Gateway serves TTS audio at `https://medassist-ai-r6es.onrender.com/audio/`, **but** there is no permanent cloud storage bucket or voice-recording upload endpoint yet.

### C. What Beshoy sent you (Symptoms, Notes & Speech-to-Text Handoff)
Beshoy finished his **5 n8n workflows + custom Whisper node** on branch `beshoy/symptomsmodule` (commit `69fe836`) and opened a PR. He tested them locally against mock servers and is waiting on **3 things from you**:
1. Review & merge his PR into `main`.
2. Production `GATEWAY_URL`, `MEDASSIST_WEBHOOK_KEY`, and `MEDASSIST_AUDIO_BASE_URL` for n8n.
3. Connecting `POST /api/transcribe` (currently a stub in `gateway/routes/transcribe.py`) and real `/api/llm` + OpenAI keys.

---

## 3. The Correct Decisions for You to Take

Make these **6 clear architectural decisions**—they keep everything secure, free ($0), and conflict-free:

### Decision 1: Use Supabase Storage (or Cloudflare R2) for Permanent Files & Audio
- **Why:** Render's free tier wipes `gateway/audio_store/` whenever the container sleeps or restarts. Also, Vercel's `api/proxy.ts` forwards JSON/text—not large binary `multipart/form-data` uploads.
- **What to decide:**
  - **Short-term (testing today):** Use `https://medassist-ai-r6es.onrender.com/audio` for quick tests.
  - **Real cloud setup ($0):** Create one free **Supabase Storage** bucket (1 GB free, gives permanent `https://...` URLs with `Content-Type` headers) for **both** Marwan's PDFs/lab images and Beshoy's patient audio recordings. Have `POST /api/documents/upload` (or signed URLs) store files there and pass the permanent URL to n8n.

### Decision 2: Keep `X-MedAssist-Key` Server-Only + Take `reviewer_id` from JWT
- **Why:** Marwan was right—putting `VITE_API_KEY` in the browser leaks your gateway key, and trusting `reviewer_id` from the request body lets any user spoof a doctor's ID.
- **What to decide:**
  - **API Key:** Already solved! Keep using Vercel's `api/proxy.ts` (`VITE_API_BASE_URL=/`, **no** `VITE_API_KEY` in browser).
  - **`reviewer_id`:** Update `gateway/routes/approvals.py` (and all new doctor review endpoints) to read `reviewer_id` from the verified JWT session (`request.state.user` via `require_roles`), falling back to the body only when n8n calls internally using `X-MedAssist-Key`.

### Decision 3: Assign Marwan the `F` Prefix (`F1–Fn`) & Unify with `observations`
- **Why:** `M` (Mazen), `N` (Nourhan), `P` (Mahmoud), and `S` (Shared) are already taken in `src/core/api/endpoints.config.ts`.
- **What to decide:**
  - Give Marwan **`F1`, `F2`, ...** (Files & Labs) and drop `proposed-` from his webhook names (use `documents-upload`, `documents-list`, `lab-analyze`, `lab-review-submit`, `lab-explain`).
  - Approve his 6 table names (`medical_documents`, `medical_document_text`, `lab_extraction_results`, `lab_review_state`, `lab_review_decisions`, `lab_explanation_drafts`) + `lab_validated_observations`—none collide with `001`–`003` (there is no `documents` table).
  - Require one bridge rule: when a doctor approves lab values, write/sync the validated rows into the existing `observations` table (`db/migrations/003_clinic_platform.sql`) with `source = 'lab_extraction'` and `validated_by = reviewer_id` so patient charts and timelines stay unified.

### Decision 4: Protect `main` — Require Marwan to Rebase First
- **Why:** You already modified shared files on `main` (`Sidebar.tsx`, `HomePage.tsx`, `router.tsx`, `styles/index.css`, `styles/tokens.css`, `e2e/a11y.spec.ts`, plus Vercel proxy & Postgres auth). If Marwan merges old shared-file edits without rebasing, he could break your live Vercel/Render deployment.
- **What to decide:** Tell Marwan to **pull/rebase onto the latest `main` first**, then open a clean PR so you can review `SHARED_CHANGES_APPLIED.md` and run `npm ci && npx vitest run && npx playwright test` without losing your cloud fixes.

### Decision 5: Choose One Path for Symptoms/Notes (`clinical.py` vs. Beshoy's n8n)
- **Why:** `main` already has pure-Python symptom/note routes in `gateway/routes/clinical.py`, while Beshoy's PR (`69fe836`) implements them as n8n workflows. Having two separate implementations will cause confusion.
- **What to decide:** Pick **one** before merging `beshoy/symptomsmodule`:
  - **Option A (Fastest for your current $0 cloud):** Keep `clinical.py` in Python on Render for symptoms/notes (works without hosting n8n), and only take Beshoy's `transcribe` node/workflow + SQL updates.
  - **Option B (Full n8n architecture):** Deploy n8n in the cloud and update `clinical.py` routes to forward to Beshoy's n8n webhooks (just like Mazen's & Nourhan's routes in `gateway/main.py`).

### Decision 6: n8n Hosting (Done) & Cloud LLM Fallback
- **n8n (Configured):** Running `medassist-n8n` (`n8nio/n8n:1.75.2`) in local Docker (`http://localhost:5678`) with `GATEWAY_URL=https://medassist-ai-r6es.onrender.com`, exposed over HTTPS via `medassist-cloudflared` at `https://genome-else-margin-wait.trycloudflare.com` (with all 5 workflows from `n8n-workflows/` imported). Finish owner setup + `X-MedAssist-Key` credential in the n8n UI, activate workflows, and set `N8N_BASE_URL` on Render to the tunnel URL. *(Note: quick tunnel URLs change if the `medassist-cloudflared` container is recreated.)*
- **LLM (`/api/llm`):** Add a cloud LLM fallback (e.g. **Gemini API** using your `GEMINI_API_KEY` or **Groq** free tier) inside `gateway/clients/ollama_client.py` so n8n workflows calling `POST https://medassist-ai-r6es.onrender.com/api/llm` get real AI responses instead of static fallback text.

---

## 4. Quick Ready-to-Send Replies

### To Marwan
1. **Upload & Serving:** We'll standardize on `POST /api/documents/upload` (`multipart/form-data`) + `GET /api/files/{document_id}` returning the file with its `Content-Type` (backed by cloud object storage such as Supabase Storage so files survive Render restarts).
2. **`reviewer_id` & `VITE_API_KEY`:** Agreed—`reviewer_id` will come from the JWT session (`request.state.user`), with body fallback only for internal `X-MedAssist-Key` calls. And `VITE_API_KEY` is already removed from the browser via our Vercel server proxy (`api/proxy.ts`).
3. **Endpoints:** Use prefix **`F1..Fn`** and drop `proposed-` from webhook paths (`documents-upload`, `lab-analyze`, `lab-review-submit`, `lab-explain`, etc.).
4. **Tables:** No name collisions (`documents` does not exist in `001`–`003`). Approved lab extractions should sync into the existing `observations` table (`003_clinic_platform.sql`).
5. **`/api/audit`:** Already **live** (`gateway/routes/audit.py`), accepts your exact 7 fields, and writes to Neon PostgreSQL.
6. **Shared files:** Rebase onto latest `main` first, then open your PR so we can review `SHARED_CHANGES_APPLIED.md` and run the full test suite.

### To the Group (Arabic — Trusted Audio Base URL)
> حالياً الـ Gateway مرفوع على Render:
> `https://medassist-ai-r6es.onrender.com`
> وملفات الصوت للـ TTS بتتخدم مؤقتاً من:
> `https://medassist-ai-r6es.onrender.com/audio/`
>
> بالنسبة لتسجيلات صوت المرضى للـ Whisper (`transcribe`) لسه مفيش Cloud Storage دائم مرفوع للـ uploads، وكمان الـ disk في Render المجاني مؤقت.
> - **للـ testing دلوقتي:** استخدم `https://medassist-ai-r6es.onrender.com/audio` كـ `MEDASSIST_AUDIO_BASE_URL` و`https://medassist-ai-r6es.onrender.com` كـ `GATEWAY_URL`.
> - **للشغل الدائم ($0):** هنعمل Bucket مجاني على **Supabase Storage** (1 GB) يرجع روابط `https://` دائمة، ونربط `POST /api/transcribe` بـ webhook بتاع Beshoy في n8n.

### To Beshoy
> Gateway + `/api/llm` + `/api/audit` are live at `https://medassist-ai-r6es.onrender.com` (use our production `MEDASSIST_WEBHOOK_KEY` in n8n). For `MEDASSIST_AUDIO_BASE_URL`, use `/audio` temporarily for testing until we connect a Supabase Storage bucket. Before merging `beshoy/symptomsmodule` (`69fe836`), let's decide whether `gateway/routes/clinical.py` stays pure Python or proxies to your n8n webhooks, and then wire `POST /api/transcribe` to your `transcribe` webhook.
