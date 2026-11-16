# Mahmoud's Contribution — Patient Data, Summarization, Read-Aloud & Gateway Infrastructure

> **Owner:** Mahmoud (Person 1)
> **Core Features:** ① Patient registration & retrieval · ② Patient file summarization · ⑬ Daily doctor briefing
> **Multimedia Feature:** 🔊 Read-aloud medical records (0.75x–2.0x speed control, section-by-section navigation & sync, side-by-side written transcript)
> **Cross-Cutting Shared Services:** API Gateway (`:8000`), S1 Text-to-Speech (`POST /api/tts`), S2 LLM Completion (`POST /api/llm`), S3 Embeddings (`POST /api/embed`), S4 Approval Service (`POST /api/approvals`), S5 Audit Log (`POST /api/audit`)

---

## 1. Architecture & Hybrid Python + n8n Design

All business rules, schema validation, de-identification, audio synthesis, and approval gating are implemented in **pure Python (`gateway/`)** with automated `pytest` verification, while **5 thin n8n workflows (`n8n-workflows/`)** provide webhook & cron orchestration:

1. **`patient-registration`** (`P1` · `POST /api/patients`)
2. **`patient-retrieval`** (`P2` · `GET /api/patients`, `GET /api/patients/:id`)
3. **`patient-summarization`** (`P3` · `POST /api/patients/:id/summary`) — strips `full_name`, `phone`, `email`, and `address` before calling the LLM; stores output with `approval_status = "draft"`.
4. **`record-readaloud`** (`P4` · `POST /api/patients/:id/readaloud`) — enforces the doctor approval gate (`403 CONTENT_NOT_APPROVED` if still draft), synthesizes each section individually to compute exact `start_second` offsets, concatenates into a single playable WAV file, and returns the synchronized transcript.
5. **`daily-doctor-briefing`** (`P5` · `GET /api/doctor/briefing` + 07:00 `Africa/Cairo` scheduled job) — aggregates SQL appointment counts, pending draft approvals, and priority alerts into a narrated morning briefing.

---

## 2. Deliverables Included in Repository

| Path | Description |
|------|-------------|
| `db/migrations/001_init.sql` | Core tables (`patients`, `medical_history`, `medications`, `visits`, `doctors`, `doctor_slots`, `daily_briefings`, `audit_log`, `approvals`) + synthetic seed data |
| `db/migrations/002_python_backend.sql` | `appointments`, `patient_summaries`, `readaloud_jobs`, and uniqueness constraints for `409 ALREADY_REVIEWED` |
| `gateway/` | FastAPI Gateway with `X-MedAssist-Key` constant-time auth, `400 INVALID_INPUT` contract error handler, S1–S6 shared services, P1–P5 routes, and n8n webhook proxy for M1–M13 & N1–N10 |
| `gateway/tests/test_gateway_contract.py` | 9 automated `pytest` tests verifying auth, error shapes, PHI stripping, approval gating, TTS synthesis, LLM schema validation, and daily briefing |
| `n8n-workflows/*.json` | 5 importable n8n workflow exports (`patient-registration.json`, `patient-retrieval.json`, `patient-summarization.json`, `record-readaloud.json`, `daily-doctor-briefing.json`) |
| `src/features/patients/` | Full React 19 + TypeScript feature module (`PatientsListPage`, `PatientDetailPage`, `DailyBriefingPage`, `ReadAloudSectionPlayer`, `PatientSummaryPanel`, `RegisterPatientModal`, dual mock/HTTP API layer, and 6 Vitest tests) |
| `docker-compose.yml` | Full local stack orchestration (`postgres`, `n8n`, `gateway`, `ollama`) |

---

## 3. Running Tests & Verification

```bash
# 1. Run Python Gateway contract & safety tests
py -m pytest gateway/tests/test_gateway_contract.py -v

# 2. Run Frontend Vitest unit tests (including P1–P5 & S4)
npm test

# 3. Type-check and build the frontend
npm run build
```

