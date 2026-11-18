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

`01_schema.sql` and `03_seed_demo.sql` are copied **unchanged** into `db/migrations/001_schema.sql` and `db/seed/03_seed_demo.sql`.

## 3. Additional endpoints (marked ADDITION in Swagger)

| Route | Purpose |
|---|---|
| `POST /webhook/knowledge-answer`, `POST /api/knowledge/answer` | Grounded answer with citations for the **doctor assistant** (retrieval + LLM using only retrieved passages; declines when nothing reliable). Not patient-facing. |
| `POST /api/files/upload` | Local replacement for the gateway upload: returns a `file_url` to pass to N2. |
| `GET /health` | No key needed. Shows DB / pgvector / provider configuration. |

Optional request field added: `patient_id` on `POST /api/audit` (S5), as described in the 01_schema.sql comment (5.5).

## 4. Interpretations of open points

| Topic | Decision taken |
|---|---|
| `total` in list responses | Number of items returned (after `limit`). |
| N1 cutoffs (open item #5) | `high >= 0.75`, `medium >= 0.50`, minimum returned score `RAG_MIN_SCORE = 0.40`. Score = cosine similarity. `source.url` is `null` (as in the contract examples). |
| N2 FILE_NOT_FOUND | Checked before answering 202 (local file exists or HTTP HEAD succeeds); the full download happens after the 202. |
| N5 | Blocked with `409 DOCUMENT_IN_USE` while educational content cites the document (enforced by the FK `ON DELETE RESTRICT`). |
| N8 `translations` | For `audience=patient` only approved translations are listed. |
| N9 retrieval | The topic text is the search query; up to 6 passages. Content saved without an image (`image_url = null`), but caption and alt text are still generated and stored. |
| S1 `speed` | Validated (0.75-2.0) but not sent: Groq Orpheus has no speed parameter. Playback speed is a player setting. |
| S4 errors | `apply_review()` raises `INVALID_INPUT` for an unknown/inactive reviewer and for approving content that has no sources. |
