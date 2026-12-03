# Medical knowledge module: completion notes

## Upgrade an existing install (3 steps)
1. `python scripts/migrate.py` (applies `004_dedup_media_safety.sql`: file hash, key points, safety flags).
2. Copy the new settings from `.env.example` into your `.env` (all have safe defaults; chunk size is now 2000/200).
3. Re-process the stored documents so they use the new chunk size and get a hash:
   `POST /api/knowledge/documents/{id}/reingest` for each (or reset the database and run `python scripts/ingest_corpus.py`).

## What was added, and the proof
| Gap | Delivered | Proof |
|---|---|---|
| Duplicate detection by file hash | SHA-256 in `knowledge_documents.file_hash` (unique), `409 DUPLICATE_DOCUMENT` naming the existing document | `test_duplicate_upload_is_refused_with_existing_id`; live re-ingest skipped all files |
| Multimedia for education content | Illustrated card (SVG, English and right-to-left Arabic) + spoken audio for every item; rebuilt when a doctor edits; `X2` to recreate | `test_n9_creates_image_and_audio_for_every_language`, `test_doctor_edit_rebuilds_image_and_audio`, cards rendered and checked visually |
| Safety screen for generated text | Dosing / diagnosis / treatment-change rules in English and Arabic, one rewrite, flags for the doctor; unsupported numbers and sentences flagged | 13 unit cases + retry and persistent-flag API tests |
| Failure handling | One retry (existing) + manual fallback: extractive draft for the doctor; answer endpoint returns the found passages | fallback API tests |
| Chunking | About 500 tokens / 50 overlap (2000 / 200 characters) + cleaning of PDF damage and running headers | unit tests |
| Evaluation | `scripts/evaluate_nourhan.py`: hit rate, MRR, grounded answers, off-topic and medical-unsupported refusals, image/audio/flag counts, latency, tokens, cost | harness tests; golden set now 16 / 6 / 8 questions |
| Performance and cost | `GET /api/metrics` | `test_metrics_endpoint_reports_latency_tokens_and_cost` |
| Postman | `postman/` collection (49 requests, 72 assertions) generated from the code | Newman run: 0 failures; staleness test |
| Corpus | 6 synthetic lab sheets (CBC, lipids, kidney, liver; English and Arabic) | ingested through the real script |

104 automated tests pass on PostgreSQL 16 + pgvector with fake AI providers.

## Not verified here, and honest limits
* **Real AI providers were not called** (no keys in the test environment). Retrieval quality, `RAG_MIN_SCORE`, the real refusal rate and real TTS output must be measured on your machine with `python scripts/evaluate_nourhan.py --include-generate`. The percentages from a run with the fake providers mean nothing.
* The WHO PDFs are not included; download them as described in `corpus/manifest.csv`. The six lab sheets are **synthetic** and not a verified source. The Egyptian guideline is not loaded (licence unconfirmed).
* The safety screen uses patterns. It catches clear dosing, diagnosis and stop-treatment wording and unsupported numbers, but it is a help for the reviewing doctor, not a replacement. Every item still needs a doctor's approval.
* Scanned (image-only) PDFs still need OCR first (the lab-files module).
* The image is a drawn card of the item's own key points, not a photo or AI-generated picture.
