# Open decisions — UNTESTED / PROVISIONAL

## Mahmoud (gateway, contracts, shared infrastructure)
- Approve or reject every proposed `proposed-*` path and assign final endpoint IDs, gateway paths, methods and status codes. Rename paths only in the single path table in `n8n/README.md`, then regenerate exports.
- Confirm C1–C12 request/response shapes, including `report_date`, `user_selected_category`, trend chart payload, extraction readback, explanation readback, and approval readback.
- Confirm upload ownership and file URL trust model, signed URL lifetime, download limits, MIME sniffing, malware scanning, cancellation, page count, PDF text extraction, and OCR service network access. The local mock now serves raw PDF/PNG/JPEG bytes with matching Content-Type; the real gateway file-serving behavior (raw bytes versus a wrapper, MIME headers, auth and streaming limits) remains UNCONFIRMED.
- Confirm the shared `documents` and `observations` schema and migration ownership with Person 1; this package uses separate `medical_documents` and `lab_validated_observations` relations; the SQL here is a proposed additive layout and must not be applied until reviewed.
- Confirm confidence scale and whether 0.8 remains a UI-only proposal; confirm canonical test/unit normalization and report-date source.
- Confirm reviewer identity is gateway/session-derived; never trust client-supplied `reviewer_id` in production.
- Confirm API key header and service credential behavior; `VITE_API_KEY` is not a secret.
- Confirm execution retention settings and safe error handling in the deployed n8n version.

## Karim (approval and audit)
- Approve `lab_explanation` as a provisional approval `entity_type`, or supply the canonical one.
- Define approval readback and whether editing an explanation returns it to pending.
- Confirm audit action names and server-side enforcement that only approved explanations are patient-visible.

## Nourhan (RAG)
- Confirm N1 retrieval request and response, source object, Arabic/English passage availability, and relevance cutoffs.
- Confirm the exact real `KNOWLEDGE_SEARCH_URL`, which must be Nourhan's n8n webhook ending `/webhook/knowledge-search` (the local mock default is `http://mock-gateway:8082/knowledge-search`). Confirm exact request body fields, auth header/key ownership, response envelope/source shape, Arabic/English passage availability, and relevance cutoffs. The workflow sends the N1 fields `query`, `language`, `filters`, and `top_k`; the extra `mock_no_passages` field is for the local test double only.
- Confirm retrieval query uses test name only and contains no patient IDs, names, values, excerpts, or other PHI.

## Person 1 / database owner
- Confirm whether the shared `documents` and `observations` already exist, their columns/constraints, migration strategy, patient FK, and ownership of immutable extracted text. See `SCHEMA_RECONCILIATION.md`.

## Runtime
- `ALLOWED_FILE_ORIGIN` must be exactly the HTTP(S) origin (scheme, hostname, port) of `GATEWAY_URL`. The logic service rejects userinfo, non-HTTP schemes, other origins, different ports, and decoded path traversal. This protects the shared `X-MedAssist-Key` on file downloads.
- PostgreSQL app data and n8n metadata use separate databases (`medassist` and `n8n`) in the same local PostgreSQL container; `init-n8n-db.sh` creates the latter on first volume initialization.
- The credential import JSON format and `n8n import:credentials` CLI behavior are assumptions pending a real n8n import test.
- Confirm deployed n8n exact version and node typeVersion compatibility. This package targets n8n 2.0.0 and calls the external pure Python `logic-service`; no Pyodide/native Python Code node is used.
