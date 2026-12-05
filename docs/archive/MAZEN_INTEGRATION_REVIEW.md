# MedAssist AI — Codebase Review & Integration Plan (`origin/Mazen` → `main`)

> **Reviewed:** `main` (`0f595fb`) vs `origin/Mazen` (`042cd35`)  
> **Deployment Context:** Vercel (Frontend) · Render (Gateway API) · Neon PostgreSQL (`neondb`) · Supabase Storage (`medassist-files`)

---

## 1. Current Status & Safe-to-Merge Items

| Area | Status | Details |
|---|---|---|
| **Git Merge** | Safe | `origin/Mazen` is a clean fast-forward on `main` (`merge-base` = `0f595fb`). |
| **Runtime Impact** | Safe | `M1–M13` remain `'mock'` by default in `src/dev/dev-store.ts`, so live pages are unaffected until explicitly switched to `'real'`. |
| **Lint & E2E Fixes** | Ready | `eslint.config.js` ignores `beshoy/lib/*.code.js` (n8n Code-node scripts), and `e2e/a11y.spec.ts` waits for `document.getAnimations()` before running axe scans. |
| **Shared UI & Auth** | Ready | WCAG contrast fixes (`AuthLayout.tsx`, `PublicLayout.tsx`, `LoginPage.tsx`, `DoctorsDirectoryPage.tsx`), `ProtectedRoute` `justSignedOut` redirect fix, RTL fixes (`Dialog.tsx`, `Stepper.tsx`, `QueryBoundary.tsx`, `TranscriptView.tsx`), and `Set All To Real` in `DevPanel.tsx`. |
| **PDF 2 Discrepancies** | Already Done on Branch | `"Lock again"` in `src/shared/ui/PhoneFrame.tsx` is **already translated** (`اقفل الشاشة مجددًا`), and `api-contract.md` (v0.3), `mazen/`, and `src/features/reminders/` **already implement `source_id`**. |

---

## 2. Critical & High-Priority Gaps (Before Flipping `M1–M13` to `'real'`)

| Severity | Area | Finding | Required Fix |
|---|---|---|---|
| **Critical** | **Auth & Privacy (IDOR)** | 6 frontend files on `origin/Mazen` hardcode `'pat_001'` (`MyAppointmentsPage.tsx`, `BookingConfirm.tsx`, `IntentForm.tsx`, `BookingChat.tsx`, `RemindersCenterPage.tsx`, `ReminderPreferencesPage.tsx`), and `gateway/main.py` does not verify JWT ownership on `M1–M13`. | Use `user?.patient_id` in the frontend **and** enforce JWT `patient_id` / `doctor_id` checks on `M1–M13` in `gateway/main.py`. |
| **Critical** | **Split `patients` & `doctors` Tables** | `mazen/` uses its own `mazen.patients` (3 demo users) and `mazen.doctors` (5 fixed doctors), missing real sign-ups (`gateway/routes/auth.py`) and admin-added doctors (`gateway/routes/doctors.py`). | Update `mazen/app/patients.py` and `mazen/app/doctors.py` to query `public.patients` and `public.doctors` directly in Neon (filtering `is_accepting_bookings = TRUE`). |
| **High** | **Neon Pooler & `search_path`** | `mazen/app/db.py` passes `options="-c search_path=mazen"` in `ConnectionPool`, which Neon's `-pooler` (PgBouncer) typically rejects at startup. | Use Neon's **direct** (non-pooler) `DATABASE_URL` for `mazen-service`, or set `search_path` via connection setup / explicit `mazen.` schema qualifiers. |
| **High** | **Cloud LLM Missing** | `gateway/clients/ollama_client.py` falls back to deterministic stubs when Ollama is absent (`MEDASSIST_AI_MODE=auto`), failing `AiIntent` (`M1`) and `AiSummary` (`M12`) schema validation (`502 AI_INVALID_OUTPUT`). | Wire a cloud LLM provider (Gemini or Groq) into `gateway/clients/ollama_client.py`. |
| **High** | **Render TTS Audio Persistence** | `gateway/clients/tts_engine.py` writes `.wav` files to ephemeral local disk (`gateway/audio_store/`) and defaults `GATEWAY_BASE_URL` to `http://localhost:8000`. | Set `GATEWAY_BASE_URL` on Render and upload generated TTS audio to Supabase Storage (`medassist-files`). |
| **High** | **Tall Page Fade-In Bug** | `src/shared/ui/ScrollAnimation.jsx` uses `IntersectionObserver` with `{ threshold: 0.1 }`, keeping containers taller than ~10× viewport height invisible (`opacity-0`). | Change `threshold: 0.1` → `threshold: 0`. |

---

## 3. Medium / Low Issues to Clean Up

- **`approvals.py` Reject Sync Bug:** Rejecting a `followup_summary` writes `review_status = 'rejected'` into `public.approvals` (causing future attempts to fail with `409 ALREADY_REVIEWED`) while leaving `mazen.followups.approval_status` as `'draft'`. Also, `record_followup_review()` mutates `mazen` over HTTP before `StoreRepository.record_approval()` writes to Postgres, risking split state if the DB write fails.
- **`AudioPlayer.tsx` Fallback & Language Bug:** Fallback mode displays a `0:00–0:06` seek bar during browser `speechSynthesis`, hardcodes `'ar'` in `speakNaturally(textToSpeak, playbackRate, 'ar')`, and rewrites `/audio/...` paths to `http://localhost:8000`. Hide the bar in fallback mode and pass the active language.
- **`PhoneFrame.tsx` Clock & Date:** `"20:00"` and `"Wednesday, 4 November"` are hardcoded; add optional `time` and `date` props.
- **Reminders Navigation Label:** Rename `"Medication Reminders"` → `"Reminders"` (`"التذكيرات"`) in `src/core/i18n/locales/{en,ar}/common.json` and `src/features/dashboard/pages/PatientDashboardPage.tsx`.
- **Daily Briefing (`P5`) DB Gap:** `StoreRepository.get_doctor_briefing_facts` in `gateway/repositories/store.py` only reads `_MEM_STORE` and has no Postgres implementation yet (prerequisite before populating `agenda_items[].reason` from `appointments.reason_text`).
- **Contract Decision (`M9` Preferences):** Decide whether preference changes should regenerate already-created `pending` reminders or apply only to newly created reminders.
- **Render Free Tier Sleep & Worker Count:** `mazen/Dockerfile` runs with `--workers 1` for APScheduler jobs (`medication_reminders.py` has a 5-minute `CATCH_UP_WINDOW`). On Render free tier (sleeps after 15m idle), an external cron ping on `/health` every 5–10 minutes (or an always-on instance) is required so reminder jobs don't stop.

---

## 4. Ordered Next Steps

### Phase 1 — Merge & Shared UI Fixes
- [ ] Merge `origin/Mazen` into `main` (keep `M1–M13` as `'mock'` in `src/dev/dev-store.ts`).
- [ ] Update `src/shared/ui/ScrollAnimation.jsx` to `{ threshold: 0 }`.
- [ ] Fix `src/shared/ui/AudioPlayer.tsx` fallback UI and language parameter.
- [ ] Add optional `time`/`date` props to `src/shared/ui/PhoneFrame.tsx` and update `nav.reminders` + `PatientDashboardPage.tsx` labels.
- [ ] Formally review and sign off on `api-contract.md` v0.3 (`source_id`).

### Phase 2 — Backend, Auth & AI Readiness
- [ ] Replace hardcoded `'pat_001'` across the 6 appointment/reminder UI files with the authenticated `user.patient_id`.
- [ ] Enforce JWT `patient_id` / `doctor_id` ownership on `M1–M13` in `gateway/main.py`.
- [ ] Update `mazen/` to read `public.patients` and `public.doctors` in Neon.
- [ ] Wire Gemini/Groq into `gateway/clients/ollama_client.py`.
- [ ] Set `GATEWAY_BASE_URL` on Render and persist TTS audio to Supabase Storage in `gateway/clients/tts_engine.py`.
- [ ] Fix `followup_summary` `reject` handling in `gateway/routes/approvals.py` (and add Postgres support to `StoreRepository.get_doctor_briefing_facts` before adding `reason_text`).

### Phase 3 — Deploy `mazen-service` & Enable Live Mode
- [ ] Deploy `mazen/Dockerfile` as a Render web service (`--workers 1`).
- [ ] Set `mazen-service` environment variables: `DATABASE_URL` (direct Neon URL), `DATABASE_SCHEMA=mazen`, `MEDASSIST_KEY`, `GATEWAY_URL`, `GATEWAY_KEY`.
- [ ] Configure an external ping on `mazen-service`'s `/health` every 5–10 minutes (or use an always-on instance).
- [ ] Set `MAZEN_SERVICE_URL` and matching `MAZEN_SERVICE_KEY` (= `mazen`'s `MEDASSIST_KEY`) on the Render gateway.
- [ ] Flip `M1–M13` from `'mock'` to `'real'` in `src/dev/dev-store.ts` and verify end-to-end.
