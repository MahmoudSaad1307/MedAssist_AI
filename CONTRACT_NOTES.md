# Contract notes: what this Python version adds or interprets

This backend follows **api-contract.md v0.1**, **01_schema.sql** and **03_seed_demo.sql**.
Nothing in the contract was changed silently. Everything below is either an **addition**
(safe under contract Part 8: new endpoints / new optional things) or an **interpretation**
of something the contract leaves open. Send this list to Mahmoud before merging (contract Part 8).

## 1. Architecture change (agreed by the brief: no n8n, no local models)

| Contract (n8n design) | This project |
|---|---|
| n8n webhook `POST /webhook/<path>` | Same path, served by FastAPI: `POST /webhook/<path>`, same input/output JSON |
| Gateway page routes (`POST /api/knowledge/search` ...) | Implemented directly in FastAPI (contract Appendix "Page calls") |
| Header Auth credential `medassist-webhook-key` | `X-MedAssist-Key` header, value from `MEDASSIST_API_KEY` in `.env` |
| `/api/llm` (open item #3) | Groq, `openai/gpt-oss-120b` (configurable: `LLM_MODEL`) |
| `/api/embed` (open item #4) | Jina `jina-embeddings-v3`, **1024 dims** (Cohere or OpenAI-compatible also supported) |
| `/api/tts` Piper | Groq Orpheus (`canopylabs/orpheus-v1-english`, `canopylabs/orpheus-arabic-saudi`) |
| `/api/transcribe` placeholder (open item #7) | Groq Whisper `whisper-large-v3-turbo` |
| `/api/approvals` temporary (open item #6) | Karim's real gate: calls the `apply_review()` DB function from 01_schema.sql |
| `/api/audit` | Calls the `log_audit()` DB function from 01_schema.sql |
| Gateway file store | `storage/` folder, served at `/files/...` |

## 2. Database additions (new migrations, no existing column changed)

| File | Addition | Why |
|---|---|---|
| `db/migrations/002_knowledge_vectors.sql` | `knowledge_chunks.embedding vector(EMBEDDING_DIM)`, `knowledge_chunks.embedding_model text`, HNSW cosine index | Replaces `02_knowledge_vectors_optional.sql` (not supplied). Vector size comes from `.env`. |
| `schema_migrations` table | created by `scripts/migrate.py` | Remembers which migration files ran. |

| `db/migrations/004_dedup_media_safety.sql` | `knowledge_documents.file_hash` (unique), `education_content.key_points jsonb`, `education_content.safety_flags jsonb` | Duplicate detection; text for the image card; findings of the safety screen for the reviewing doctor. |

`01_schema.sql` and `03_seed_demo.sql` are copied **unchanged** into `db/migrations/001_schema.sql` and `db/seed/03_seed_demo.sql`.

## 3. Additional endpoints (marked ADDITION in Swagger)

| Route | Purpose |
|---|---|
| `POST /webhook/knowledge-answer`, `POST /api/knowledge/answer` | Grounded answer with citations for the **doctor assistant** (retrieval + LLM using only retrieved passages; declines when nothing reliable). Not patient-facing. |
| `POST /api/files/upload` | Local replacement for the gateway upload: returns a `file_url` to pass to N2. |
| `GET /health` | No key needed. Shows DB / pgvector / provider configuration. |

| `POST /webhook/education-media`, `POST /api/education/{id}/media` | Create the image and audio of one item again (e.g. after speech was down). |
| `GET /api/metrics` | Response time, token use and estimated cost per workflow. |

Optional response fields added (existing fields unchanged):
* N9 items: `image_url`, `audio_url`, `source` (`ai` or `fallback`), `safety_flags` (list of types); optional top-level `warnings`.
* N8 (`audience=doctor` only) and N10: `safety_flags`. N10 also `image`, `audio_url`.
* `knowledge-answer` when the AI is down: `fallback: true` and the found passages in `citations`.
* `knowledge-answer` also returns `decline_reason` (`no_passages`, `not_in_passages`, `ai_unavailable`, or `null` when it answered), and uses prompt `answer_v2`.

New error: **`409 DUPLICATE_DOCUMENT`** on N2 when the same file (SHA-256) is already stored; `details` names the existing `document_id`.

Optional request field added: `patient_id` on `POST /api/audit` (S5), as described in the 01_schema.sql comment (5.5).

## 4. Interpretations of open points

| Topic | Decision taken |
|---|---|
| `total` in list responses | Number of items returned (after `limit`). |
| N1 cutoffs (open item #5) | `high >= 0.75`, `medium >= 0.50`, minimum returned score `RAG_MIN_SCORE = 0.40`. Score = cosine similarity. `source.url` is `null` (as in the contract examples). |
| N2 FILE_NOT_FOUND | Checked before answering 202 (local file exists or HTTP HEAD succeeds); the full download happens after the 202. |
| N5 | Blocked with `409 DOCUMENT_IN_USE` while educational content cites the document (enforced by the FK `ON DELETE RESTRICT`). |
| N8 `translations` | For `audience=patient` only approved translations are listed. |
| N9 retrieval | The topic text is the search query; up to 6 passages. |
| N9 multimedia | Every item gets an SVG illustrated card (`image_url`, with the caption and alt text) and a WAV recording of the transcript (`audio_url`). If speech is unavailable, `audio_url` is `null`, `warnings` says so, and X2 can create it later. A doctor edit rebuilds image and audio (S4 hook). |
| N9 safety | Text with dosing / diagnosis / treatment-change wording is rewritten once; what remains is saved with `safety_flags` (severity `blocking`) for the doctor. Unsupported numbers and weakly supported sentences are flagged with severity `review`. The screen is a help for the reviewer, not a replacement. |
| N9 when the AI is down | After the single automatic retry, an extractive draft (verbatim source passages, flag `fallback_extractive_draft`) is saved for languages in which sources exist; other languages are skipped with a warning. If nothing can be created the original 502/503 is returned. |
| Chunking | About 500 tokens with 50 overlap as in the team plan (2000 / 200 characters), after cleaning (hyphenation, ligatures, running headers/footers, page numbers). |
| S1 `speed` | Validated (0.75-2.0) but not sent: Groq Orpheus has no speed parameter. Playback speed is a player setting. |
| S4 errors | `apply_review()` raises `INVALID_INPUT` for an unknown/inactive reviewer and for approving content that has no sources. |
