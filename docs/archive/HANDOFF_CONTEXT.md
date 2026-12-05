# MedAssist AI — Chat Handoff Context

> Paste this file into a new chat to continue. Last updated: 2026-11-13.

## 1. Project Snapshot
- **Workspace:** `d:\Tech\MedAssist_AI` (Windows, PowerShell)
- **Frontend:** React + Vite + TypeScript + TanStack Query + Tailwind, port **3000** (`npm run dev`)
- **Backend gateway:** Python **FastAPI** (`gateway/`), port **8000**
- **My scope (Mahmoud):** Patients **P1–P5** + Shared services **S1–S5** (TTS, LLM, Embeddings, Approvals, Audit). Automation is done in **Python, not n8n**.
- **Contract:** `api-contract.md` is the source of truth: `snake_case`, Egypt time `+02:00`, `{error, code}` error shape, **no extra response fields**, no PHI in LLM prompts or audit logs, every audio comes with a transcript.
- **UI default language:** Arabic (RTL), `VITE_DEFAULT_LANGUAGE=ar`

## 2. Host / Command Rules
- Use `py`, never `python`.
- Use `;` in PowerShell, never `&&`.
- `ffmpeg.exe` is installed and on PATH (`D:\ffmpeg-7.1.1-full_build`).
- **Start the gateway WITHOUT `--reload`.** Hung `--reload` processes previously blocked port 8000 and made the frontend show "Could not load patient record / timeout".
  ```powershell
  py -m uvicorn gateway.main:app --host 0.0.0.0 --port 8000
  ```
  If port 8000 hangs: `Get-NetTCPConnection -LocalPort 8000` → `Stop-Process -Id <pid> -Force`.
- Tests:
  ```powershell
  py -m pytest gateway/tests/test_gateway_contract.py -v   # 11 passing
  npx tsc -b                                               # exit 0
  npm test                                                 # 9 files / 33 tests passing
  npm run build                                            # passes
  ```

## 3. Requirements From the User (still in force)
1. **All audio, mock data, and instructions are in Arabic**, except **medicine names, which stay in English** (e.g. `Metformin HCl`, `Lisinopril`, `Levothyroxine Sodium`, `Salbutamol Inhaler`, `Amlodipine`).
2. **Written transcripts show both English and Arabic medicine names**, e.g. `Metformin HCl (ميتفورمين هيدروكلوريد)`.
3. **The voice must sound like a real human (Gemini/ChatGPT quality):** natural pauses, breathing, clear voice, not robotic or Google-Translate-like. ✅ The user confirmed the current result: "that voice looks natural and better from all others".

## 4. What Was Built (by area)

### 4.1 Voice / TTS engine — `gateway/clients/tts_engine.py`
Provider order inside `_synthesize_raw_frames` (controlled by `MEDASSIST_TTS_MODE`, default `auto`):
1. **Gemini native-audio TTS** (`_synthesize_gemini_tts`) when `GEMINI_API_KEY` is set. **This produced the voice the user liked.**
   - REST `POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`, with `responseModalities: ["AUDIO"]` and `speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName`.
   - Model: `GEMINI_TTS_MODEL` (default `gemini-2.5-flash-preview-tts`). If that is unset, the code discovers TTS models via `/v1beta/models` and ranks them with `rank_gemini_tts_models` (Flash first, then Pro, then Lite), trying up to 3 models.
   - Voice: `GEMINI_TTS_VOICE` (default `Sulafat` for Arabic, `Achird` for English). Other options: Kore, Charon, Puck, Aoede, and more.
   - Style prompt: `GEMINI_TTS_DIRECTOR_NOTES["ar"]` asks for a warm, calm, reassuring voice with Egyptian Arabic intonation, natural breathing, pauses at commas and stops, and medicine names pronounced in English. It can be overridden with `GEMINI_TTS_STYLE`.
   - Gemini returns 24 kHz s16le PCM. `_pcm_resample` (ffmpeg) converts it to **22,050 Hz mono WAV** and applies `atempo` for the speed setting.
2. **OpenAI `gpt-4o-mini-tts`** (`_synthesize_openai_tts`) when `OPENAI_API_KEY` is set (voice `OPENAI_TTS_VOICE`, default `nova`).
3. **Microsoft neural voice via `edge-tts`** (`_synthesize_edge_neural_tts`). Free and needs no key. Voices: `ar-EG-SalmaNeural` / `en-US-AvaMultilingualNeural`. The text is split per sentence (`_split_natural_sentences`), with a 320 ms pause between sentences and a pace of −5%. Note: this uses an unofficial endpoint.
4. **Google Translate TTS** (`_synthesize_bilingual_google_tts`). Legacy and robotic; only used if `MEDASSIST_TTS_MODE=google`.
5. **Offline tone** (`_generate_pcm_frames`). Used when `MEDASSIST_TTS_MODE=local` (pytest) or when every other provider fails.

Other helpers in the same file:
- `MEDICINE_ARABIC_MAP`, `format_bilingual_medicine_transcript` (idempotent).
- `strip_arabic_medicine_gloss_for_speech`: removes the Arabic gloss before speaking and converts `mg`/`mcg`/`ml` to مليجرام/ميكروجرام/مليلتر.
- `split_bilingual_speech_segments`, `_natural_pause_text`.
- Cache: `gateway/audio_store/.cache/*.pcm`, keyed by provider, model, voice, speed, style, and text.
- `synthesize_sections` puts a **0.6 s** pause between sections. Its `transcript` output is bilingual-formatted.
- `MEDASSIST_TTS_DEBUG=true` prints Gemini errors (for example 429 quota or 403) to the uvicorn log.

### 4.2 Gateway config
- `gateway/main.py`:
  - Adds itself to `sys.path` so `gateway.main` imports from the repo root.
  - Calls `load_dotenv(<root>/.env, override=False)`.
- `gateway/requirements.txt`: added `edge-tts>=7.0.0`. The package is installed.
- `.env` (root) keys:
  ```env
  VITE_API_BASE_URL=http://localhost:8000
  VITE_API_KEY=dev_local_gateway_key_secret_123
  VITE_DEFAULT_LANGUAGE=ar
  MEDASSIST_TTS_MODE=auto
  GEMINI_API_KEY=<user's key — set, do not commit>
  GEMINI_TTS_MODEL=gemini-2.5-flash-preview-tts
  GEMINI_TTS_VOICE=Sulafat
  MEDASSIST_TTS_VOICE_AR=ar-EG-SalmaNeural
  MEDASSIST_TTS_VOICE_EN=en-US-AvaMultilingualNeural
  # OPENAI_API_KEY=   # optional
  ```

### 4.3 Arabic data with English medicine names
- **Backend seed** `gateway/repositories/store.py` (`_INITIAL_STATE`):
  - Patients: `pat_001` أحمد محمد التجريبي (summary approved), `pat_002` مريم حسن التجريبية (summary draft), `pat_003` خالد محمود التجريبي (summary approved).
  - Doctors: `doc_003` د. طارق منصور التجريبي, `doc_004` د. سارة التجريبية, `doc_005` د. أحمد حسن التجريبي.
  - Conditions, instructions, visits, appointments, and summaries are all in Arabic.
- **SQL seeds:** `db/migrations/001_init.sql` and `002_python_backend.sql` are synced to the same data.
- **`gateway/clients/ollama_client.py`:** `_deterministic_clinical_fallback` defaults to Arabic and echoes the conditions and medications from the prompt.
- **`gateway/routes/patients.py`:** the summary system prompt asks for Arabic with English medicine names.
- **`gateway/routes/briefing.py`:**
  - The narrative mentions Metformin HCl and Levothyroxine Sodium.
  - `audio_transcript` is passed through `format_bilingual_medicine_transcript`.
  - The alert patient name is in Arabic.
- **Frontend mocks** (all in Arabic with English medicine names):
  - `src/features/patients/mocks/patients.data.ts`
  - `patients/api/patients.mock.ts` (bilingual transcript in read-aloud and briefing)
  - `reminders/mocks/reminders.data.ts`, `reminders/api/reminders.mock.ts` (default language `ar`)
  - `followups/mocks/followups.data.ts`
  - `appointments/mocks/appointments.data.ts`

### 4.4 Frontend audio / UI
- `src/shared/utils/bilingual-medicine.ts` provides:
  - `MEDICINE_ARABIC_MAP`, `formatBilingualMedicineTranscript`, `stripArabicMedicineGloss`, `splitBilingualSpeechSegments`
  - `pickNaturalVoice`, which prefers "Natural", "Online", or Google browser voices
  - `speakNaturally`, the browser fallback
- Tests for it are in `bilingual-medicine.test.ts`.
- `src/shared/ui/AudioPlayer.tsx`:
  - Plays the real `.wav` from `:8000`.
  - Falls back to the browser `speakNaturally` only if the audio fails.
- `src/features/patients/components/ReadAloudSectionPlayer.tsx`:
  - Plays the real `<audio>` and drives `currentTime` through `onTimeUpdate`.
  - Runs a simulated timer plus browser speech only on error, so nothing double-speaks.
  - Shows the transcript in bilingual form.
- `AutomationGatewayPage.tsx` (`/patients/gateway`):
  - Defaults to Arabic for S1/S2/S3 inputs.
  - Shows a bilingual `TranscriptView` under the S1 audio.
  - Timeouts are 60 s.
- `DailyBriefingPage.tsx` (Arabic doctor dropdown), `ReminderAudioCard.tsx`, `FormatPreview.tsx`, and `education/components/ContentAudio.tsx` all pass `transcript` to `AudioPlayer` and display bilingual transcripts.
- `src/features/patients/api/patients.http.ts`: summary, read-aloud, and briefing calls use `timeoutMs: 60000`.

### 4.5 Earlier work in this chat (still in place)
- `/patients/gateway` interactive S1–S5 tester page:
  - Registered in `feature-registry.ts`.
  - Linked from `Sidebar.tsx`, `HomePage.tsx`, `DevPanel.tsx`, and `PatientsListPage.tsx`.
- `src/dev/dev-store.ts`: P1–P5 and S1–S5 default to `'real'` (storage key `medassist_dev_settings_v2`).
- `src/core/api/mock-runner.ts`: in real mode, falls back to the mock on network failure (`ApiError.status === 0`).
- `vite.config.ts`: `watch.ignored` excludes generated files.
- Plan artifacts from earlier in the chat: `Mahmoud_Implementation_Plan.md` and `MedAssist_Evaluation.md`, in the agent artifacts folder.

## 5. Tests Added / Updated
- `gateway/tests/test_gateway_contract.py`:
  - The fixture sets `MEDASSIST_TTS_MODE=local`.
  - Added `test_bilingual_medicine_transcript_and_speech_segmentation` and `test_gemini_tts_ranking_and_natural_sentence_pauses`.
  - The P5 test asserts that `Metformin HCl (ميتفورمين هيدروكلوريد)` appears in `audio_transcript`.
- `src/features/patients/api/patients.mock.test.ts`: the briefing test now asserts the bilingual `audio_transcript`. It no longer expects it to equal `summary`.
- Teammates' tests are untouched and passing: appointments, knowledge, education (`edu_0001` and `edu_0003` kept), and LockScreenSimulator.

## 6. Current State / Known Notes
- A server restart stopped all background processes. **Restart the gateway** (command in §2) and the Vite dev server before testing.
- The Gemini key is set in `.env`. The natural voice heard on `/patients/pat_001` read-aloud came from this path.
- Gemini preview TTS models can return **429/403** on free-tier keys. The engine then silently falls back to Microsoft neural. Set `MEDASSIST_TTS_DEBUG=true` to see why.
- The audio cache means identical text replays instantly. Change the text, voice, or style to hear a newly generated version.
- Don't commit `.env` (it contains `GEMINI_API_KEY`).

## 7. Possible Next Steps
- Add a voice/style picker in the UI (Sulafat / Kore / Charon / Puck) that sends `voice` to `/api/tts`. The contract already has a `voice` field.
- Stream Gemini audio for lower latency on long read-alouds, or synthesize all sections in one request for even smoother prosody.
- Move teammate features (appointments, reminders, follow-ups) from MOCK to real gateway endpoints.
- Add a `.gitignore` entry for `gateway/audio_store/*.wav` and `.cache/`, if one is missing.
