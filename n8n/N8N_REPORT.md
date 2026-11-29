# Marwan n8n package — Round 4 defect-fix report

**Overall status: Round 4 source-level defects addressed; n8n import/activation, PostgreSQL, Docker Compose, Postman and end-to-end runtime behavior remain UNTESTED.** Local Python tests, workflow static checks, response-shape checks, synthetic report generation, OCR/logic/mock-LLM accuracy evaluation and Python compilation were executed. Passing static/unit checks do not establish that n8n imports, SQL executes, or workflows activate/run correctly.

## 1. Scope and source

- Working source: the supplied `MedAssist_AI_Marwan_n8n_implementation.zip`, with the supplied `api-contract.md` consulted for N1 and N9. The existing `schema.sql`, `logic/lab_logic.py`, logic service, mock gateway, OCR service, samples, tests and workflow-builder approach were retained and modified only where needed for the requested defects.
- Files changed: files under `n8n/` plus the explicitly requested generated report `docs/marwan/ACCURACY_REPORT.md`. No application source files outside `n8n/` were changed.
- Git branch: not created; the supplied ZIP does not contain `.git`.
- All fixtures/data are synthetic. No real patient data is included.


## Round 4 — requested defects and actual verification

### Defect-by-defect changes

| Round 4 item | Change made | Current verification / status |
|---|---|---|
| 1. Audit contract | All six Audit HTTP nodes now send exactly `actor`, `action`, `workflow_id`, `entity_type`, `entity_id`, `model`, `prompt_version`. `workflow_id` is the exact webhook path; actor comes from upload/reviewer/request identity fields; model is taken from each `/api/llm` response when used; non-AI actions send null model and prompt version. Mock `/api/audit` validates the exact seven-key shape, stores a server timestamp, and returns HTTP 200 `{audit_id}`. | Pytest covers contract body, rejects extra/missing keys, verifies generated audit bodies through static checker. n8n/gateway integration UNTESTED. |
| 2. Approval contract | Mock `/api/approvals` returns exactly `entity_type`, `entity_id`, `review_status`, `reviewed_by`, `reviewed_at`. The decide workflow writes `review_status` from the gateway response, not from a locally derived decision. | Pytest verifies the exact response shape and statuses. Gateway/n8n execution UNTESTED. |
| 2. File download | Mock file endpoint now serves raw PDF/PNG/JPEG bytes and a MIME type inferred from the fixture extension. Added HTTP-level tests for PDF signature and PNG signature/content type. Real gateway serving behavior remains UNCONFIRMED. | Pytest exercises the local HTTP handler and checks `%PDF-` and PNG magic bytes. Real gateway UNTESTED. |
| 3. Synthetic reports | Added a reproducible generator based on existing synthetic ground-truth JSON. It emits 3 selectable-text PDFs, 1 scanned-style two-page PDF, 2 PNGs and 1 JPG. The scanned page is rasterized, rotated and noise-affected; fixtures include bilingual text, one-sided ranges and qualitative results. Mock gateway Dockerfile copies the generated fixtures for serving. | Generator executed; fixture integrity/signature pytest cases PASS. Actual OCR executed by the accuracy evaluator. Docker image and n8n Extract From File behavior UNTESTED. |
| 4. Accuracy report | Added `run_accuracy_eval.py`: OCR service -> mock `/api/llm` extraction -> `/parse/lab-results`. It reports per-field exact accuracy and every mismatch. `--gateway-url` uses a separate output file `ACCURACY_REPORT.gateway.md` so it cannot overwrite the mock baseline. | Executed against all 7 generated fixtures using local Tesseract `eng+ara`; 210 field comparisons, 177 exact matches, 33 mismatches. This measures OCR/mock plumbing, not model quality. Real gateway/Ollama run UNTESTED. |
| 5. Schema collisions | Renamed Marwan's table to `medical_documents` and view to `lab_validated_observations` in schema, seed, all workflow SQL and generated Postgres nodes. Added `SCHEMA_RECONCILIATION.md` mapping these to Person 1's `documents` / `observations` concepts and listing Mahmoud's confirmations. | Static checker rejects stale unprefixed relation references. All per-workflow SQL files have SHA-256 `f55f12387966f0d1e1c6ce94c5dbb7843411436b117ec969e724a7c5626b93c4`, identical to `schema.sql`. PostgreSQL migration/seed execution UNTESTED. |

### Real command output

**Workflow generation — `python n8n/build_workflows.py`**

```text
document-processing: 70 nodes; entry-point reachable nodes {'process': 29, 'list': 8, 'get': 4, 'retry': 29}
lab-report-analyzer: 29 nodes; entry-point reachable nodes {'analyze': 13, 'read': 4, 'review': 12}
lab-explainer: 44 nodes; entry-point reachable nodes {'trend': 6, 'generate': 24, 'explanation_read': 4, 'decide': 10}
Generated 3 workflow exports and 3 operation-specific Postman collections (UNTESTED).
```

**All Python suites — `python -m pytest -q n8n/logic n8n/logic-service n8n/ocr-service n8n/mock-gateway n8n/tests`**

```text
........................................                                 [100%]
41 passed in 1.34s
```

**Workflow static checker — `python n8n/scripts/check_n8n_exports.py`**

```text
document-processing.json: nodes=70 types={'n8n-nodes-base.webhook': 4, 'n8n-nodes-base.httpRequest': 13, 'n8n-nodes-base.respondToWebhook': 31, 'n8n-nodes-base.if': 7, 'n8n-nodes-base.postgres': 10, 'n8n-nodes-base.set': 1, 'n8n-nodes-base.extractFromFile': 2, 'n8n-nodes-base.merge': 2}
  entry proposed-medical-documents-process: nodes=29
  entry proposed-medical-documents-list: nodes=8
  entry proposed-medical-documents-get: nodes=4
  entry proposed-medical-documents-retry: nodes=29
PASS document-processing.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
lab-explainer.json: nodes=44 types={'n8n-nodes-base.webhook': 4, 'n8n-nodes-base.postgres': 8, 'n8n-nodes-base.respondToWebhook': 21, 'n8n-nodes-base.httpRequest': 8, 'n8n-nodes-base.if': 3}
  entry proposed-lab-trend-read: nodes=6
  entry proposed-lab-explanation-generate: nodes=24
  entry proposed-lab-explanation-read: nodes=4
  entry proposed-lab-explanation-decide: nodes=10
PASS lab-explainer.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
lab-report-analyzer.json: nodes=29 types={'n8n-nodes-base.webhook': 3, 'n8n-nodes-base.respondToWebhook': 14, 'n8n-nodes-base.postgres': 5, 'n8n-nodes-base.httpRequest': 5, 'n8n-nodes-base.set': 1, 'n8n-nodes-base.if': 1}
  entry proposed-lab-report-analyze: nodes=13
  entry proposed-lab-extractions-read: nodes=4
  entry proposed-lab-extraction-review: nodes=12
PASS lab-report-analyzer.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
PASS referenced webhook paths: 11 smoke/Postman paths are defined and unique
```

**Response shape checker — `python n8n/scripts/check_response_shapes.py`**

```text
PASS medical_document.json
PASS lab_extraction.json
PASS validated_observation.json
PASS explanation.json
PASS Postman happy-path response examples: 12 strict JSON object(s); operation-specific folders and closed response shapes
```

**Synthetic fixture generator — `python n8n/scripts/generate_synthetic_reports.py`**

```text
Generated 4 PDFs (3 selectable-text, 1 raster-scanned) and 3 images (2 PNG, 1 JPG).
  synthetic-cbc-selectable.pdf: 23430 bytes [selectable_pdf]
  synthetic-chemistry-selectable.pdf: 22810 bytes [selectable_pdf]
  synthetic-bilingual-selectable.pdf: 24114 bytes [selectable_pdf_bilingual]
  synthetic-cbc-scanned.pdf: 270532 bytes [scanned_pdf]
  synthetic-cbc-scan.png: 153229 bytes [scanned_image]
  synthetic-bilingual-chemistry.png: 55556 bytes [bilingual_image]
  synthetic-qualitative-report.jpg: 55602 bytes [qualitative_image]
```

**Accuracy evaluator — `python n8n/scripts/run_accuracy_eval.py`**

```text
Accuracy evaluation provenance: OCR service + mock LLM; this measures the plumbing, not model quality
Fixtures evaluated: 7; skipped: 0; field comparisons: 210; exact matches: 177; mismatches: 33
  synthetic-cbc-selectable.pdf: GT=4, extracted=4, matched=4, OCR pages=2
  synthetic-chemistry-selectable.pdf: GT=3, extracted=3, matched=3, OCR pages=1
  synthetic-bilingual-selectable.pdf: GT=2, extracted=2, matched=2, OCR pages=1
  synthetic-cbc-scanned.pdf: GT=4, extracted=4, matched=4, OCR pages=2
  synthetic-cbc-scan.png: GT=3, extracted=3, matched=3, OCR pages=1
  synthetic-bilingual-chemistry.png: GT=3, extracted=3, matched=3, OCR pages=1
  synthetic-qualitative-report.jpg: GT=2, extracted=2, matched=2, OCR pages=1
Report written: docs/marwan/ACCURACY_REPORT.md
```

**Python compilation**

`python -m py_compile n8n/build_workflows.py n8n/logic/lab_logic.py n8n/logic-service/logic_service.py n8n/mock-gateway/mock_gateway.py n8n/ocr-service/ocr_app.py n8n/scripts/check_n8n_exports.py n8n/scripts/check_response_shapes.py n8n/scripts/generate_synthetic_reports.py n8n/scripts/run_accuracy_eval.py n8n/scripts/e2e_smoke.py n8n/scripts/make_credentials.py` exited 0 with no output.

### Still UNTESTED

- n8n workflow import, credentials import, activation, expressions, binary-data mapping and Respond-to-Webhook async continuation.
- Docker Compose build/start and mock-gateway image inclusion of `n8n/fixtures/`.
- PostgreSQL schema migration, trigger behavior, seed data, Postgres query execution and transaction semantics.
- Postman requests/assertions and `scripts/e2e_smoke.py` against the running stack.
- Real gateway audit/approval contracts and actual file-serving response bytes/content-type.
- Real Nourhan knowledge-search webhook and real gateway/Ollama accuracy run.
- Person 1's approval of the namespaced schema mapping and any integration with shared `documents` / `observations`.

## 2. Defects addressed

| Round 3 defect | Change made | Verification actually performed |
|---|---|---|
| 1. Duplicate extraction-read webhook and missing explanation-read endpoint | `lab-explainer` now builds the distinct `explanation_read` operation at `proposed-lab-explanation-read`. It reads `lab_explanation_drafts` and returns exactly `explanation_id, document_id, patient_id, review_status, reviewed_by, reviewed_at, text_en, text_ar, sources, generation_status`; empty text/reviewer fields are null. Unknown IDs return 404. Patient audience receives 403 for every non-approved review state without draft text. Clinician read of `NO_SOURCES_FOUND` returns 422. | Static checker found 11 referenced paths defined exactly once across the three generated exports. Response-shape checker validated 12 Postman happy-path/readback examples. Runtime remains UNTESTED. |
| 2. Shared-key leak / SSRF on document downloads | `/validate/document-input` validates the source URL against `ALLOWED_FILE_ORIGIN` (or configured `GATEWAY_URL` origin), compares scheme/host/port, rejects userinfo, non-HTTP(S), different hosts/ports, fragments and decoded traversal. Process downloads occur only after this validation branch. Retry reloads the stored URL and calls the same validation endpoint before attaching `X-MedAssist-Key`. Static checker detects body-derived download URLs carrying the key without an upstream logic validation node. | Added unit cases for another host, same host/different port, `file://`, `http://gateway@evil`, encoded dot traversal, and the allowed-origin happy path. All passed in the 41-test suite. Static checker passed for all exports. Runtime HTTP behavior remains UNTESTED. |
| 3. Knowledge search incorrectly routed through gateway | Added `KNOWLEDGE_SEARCH_URL`; workflow now uses that variable, not `GATEWAY_URL/knowledge-search`. Local default is `http://mock-gateway:8082/knowledge-search`. Docs state production value must be Nourhan's n8n webhook URL ending `/webhook/knowledge-search`; N1 request fields are `query`, `language`, `filters`, `top_k`. | Generated workflow JSON and YAML parsed; static checker passed. Actual Nourhan URL/body/auth still require confirmation and are UNTESTED. |
| 4. Explanation generation not respond-first | After verified-input validation, the workflow inserts a `pending`/`generating` draft with empty bilingual text and responds 202 before retrieval/LLM. Background work then calls knowledge search, LLM and output validation. It updates to `ready`, or `failed` with a safe error; no passages persist `generation_status='failed'` and `generation_error_code='NO_SOURCES_FOUND'`. Explanation read returns 422 for that failure. | Static checker and response-shape checker passed. E2E smoke script now polls the explanation read endpoint until `ready`; it was not run because Compose/n8n/Postgres are unavailable. Respond-to-Webhook behavior after the initial 202 is runtime-UNTESTED. |
| 5. Test/runtime setup gaps | Added `requirements-dev.txt`; OCR tests skip with an explicit message if FastAPI/Pillow/pytesseract/pdf2image/multipart or Tesseract is absent. Added `make_credentials.py`, matching stable credential IDs in the exports; a one-shot Compose import profile imports credentials before workflows after owner setup. n8n metadata now uses a separate `n8n` database, while app tables stay in `medassist`. | Credential generator ran with dummy values and generated the expected two credential records; the temporary secret-bearing file was deleted. Compose YAML parsed. n8n CLI credential import, Docker and PostgreSQL remain UNTESTED. |

## 3. Generated workflows

`n8n/build_workflows.py` remains the sole generator for workflow exports and Postman collections. Latest real output:

```text
document-processing: 70 nodes; entry-point reachable nodes {'process': 29, 'list': 8, 'get': 4, 'retry': 29}
lab-report-analyzer: 29 nodes; entry-point reachable nodes {'analyze': 13, 'read': 4, 'review': 12}
lab-explainer: 44 nodes; entry-point reachable nodes {'trend': 6, 'generate': 24, 'explanation_read': 4, 'decide': 10}
Generated 3 workflow exports and 3 operation-specific Postman collections (UNTESTED).
```

| Workflow | Total nodes | Node types |
|---|---:|---|
| document-processing | 70 | 4 Webhook, 31 Respond to Webhook, 7 IF, 10 Postgres, 13 HTTP Request, 1 Set, 2 Extract From File, 2 Merge |
| lab-report-analyzer | 29 | 3 Webhook, 14 Respond to Webhook, 1 IF, 5 Postgres, 5 HTTP Request, 1 Set |
| lab-explainer | 44 | 4 Webhook, 21 Respond to Webhook, 3 IF, 8 Postgres, 8 HTTP Request |

Node `typeVersion` values authored:

| Core node | typeVersion |
|---|---:|
| Webhook | 2.1 |
| Respond to Webhook | 1.4 |
| IF | 2.2 |
| Set | 3.4 |
| Merge | 3 |
| Postgres | 2.6 |
| HTTP Request | 4.2 |
| Extract From File | 1.1 |

No Code node is generated. No Pyodide Python Code node is used. SQL values are supplied via Postgres `queryReplacement`. HTTP Request and Postgres nodes use `onError: continueErrorOutput`; their error outputs have response paths in the generated graph. Execution success/error data saving is disabled. These are static-export properties only.

## 4. Security behavior for file downloads

- `ALLOWED_FILE_ORIGIN` must be the exact origin of `GATEWAY_URL` (scheme, hostname and port). Compose defaults it to the gateway origin in the local rig.
- The logic service compares normalized origins and rejects non-HTTP(S), userinfo, different host/port, URL fragments and path traversal after repeated percent-decoding.
- The `Download source file` request is reachable only through `Validate document input` and its valid branch.
- The `Download retry source` request is reachable only through `Validate retry source URL` and its valid branch. It does not trust the URL merely because it came from the database.
- The shared `X-MedAssist-Key` header is attached to the file request only after the origin check succeeds. Errors do not echo the submitted URL.
- Static checker confirms both body-derived download requests have an upstream `/validate/document-input` HTTP node. DNS rebinding and production gateway URL ownership are outside the tested scope.

## 5. Explanation read and asynchronous generation

The `lab-explainer` operation is now `explanation_read`, not the extraction `read` operation. Its path is `proposed-lab-explanation-read`, distinct from `proposed-lab-extractions-read`.

Read success object has exactly these fields:

```json
{
  "explanation_id": "...",
  "document_id": "...",
  "patient_id": "...",
  "review_status": "pending",
  "reviewed_by": null,
  "reviewed_at": null,
  "text_en": null,
  "text_ar": null,
  "sources": [],
  "generation_status": "generating"
}
```

Unknown ID: 404 `DOCUMENT_NOT_FOUND`. Patient audience with pending/rejected status: 403 `CONTENT_NOT_APPROVED`, with no draft text in the body. A doctor can poll `generation_status`. When no reliable sources are returned, the generation row is stored as failed with `NO_SOURCES_FOUND`; doctor readback returns 422. The Postman collection stores the generate response ID in a collection variable and includes a poll request; the E2E smoke script polls until ready. Neither was run against n8n.

The async workflow sends a Respond-to-Webhook node after the draft insert, then continues background work. Error branches after the initial 202 update the generation row to `failed`; their downstream Respond nodes are retained to satisfy the configured error-output contract. Whether a second Respond-to-Webhook execution is accepted/ignored by the deployed n8n version must be confirmed in a real import/run. Do not consider async behavior verified until that test passes.

## 6. Knowledge-search contract / provisional value

The supplied `api-contract.md` N1 describes Nourhan's webhook path as `knowledge-search`, called at `/webhook/knowledge-search`, with request fields `query`, `language`, `filters` and optional `top_k`; response includes `answerable`, `message`, `results` with `chunk_id`, `text`, `score`, `relevance_label`, nested `source`, and `total`.

The local mock gateway serves the same N1-shaped result envelope at `/knowledge-search` on port 8082. This is intentionally a local test URL, not Nourhan's real URL. Set `KNOWLEDGE_SEARCH_URL` to Nourhan's webhook URL in the integrated environment. **Nourhan must confirm exact host, path, request body, authentication/header, response shape, source object and relevance policy.** The extra `mock_no_passages` flag is for local mock testing only and is omitted when undefined.

## 7. Credentials and databases

`n8n/scripts/make_credentials.py` writes `n8n/credentials.generated.json` (mode 0600, git-ignored) with:

- `medassist-postgres`, type `postgres`, configured from `POSTGRES_*` variables.
- `medassist-webhook-key`, type `httpHeaderAuth`, `data.name = X-MedAssist-Key`, value from `MEDASSIST_WEBHOOK_KEY`.

The workflow exports refer to the stable IDs emitted by the script. The generator assumes the n8n CLI credential-import JSON shape is a JSON array of `{id,name,type,data}` objects and assumes `n8n import:credentials --input=...` accepts it. **This export format, CLI command, encryption behavior and workflow credential linking are UNTESTED in n8n.** The temporary dummy credential file used for local structure verification was removed.

PostgreSQL app tables are in `medassist`; `init-n8n-db.sh` creates a separate `n8n` database for n8n metadata. The init script runs only when the PostgreSQL volume is initialized for the first time. Existing volumes need a manual database creation or a clean local volume reset. No database was started or queried.

## 8. Postman collections

The generated collections contain operation-specific cases:

- document-processing: 4 folders (process, list, get, retry)
- lab-report-analyzer: 3 folders (analyze, read, review)
- lab-explainer: 4 folders (trend, generate, explanation_read, decide)

Every request includes status, single-object and exact closed-key assertions. Explanation read cases include doctor pending read, poll-until-ready read, patient pending/rejected 403, approved patient 200, unknown ID 404, no-source 422, and AI-unavailable failed-state readback. Generate no-source and AI-unavailable cases expect 202 first; readback then verifies the stored state. All Postman requests and examples are **UNTESTED** against an n8n runtime.

## 9. Real command outputs

### Workflow generation

Command: `python n8n/build_workflows.py`

```text
document-processing: 70 nodes; entry-point reachable nodes {'process': 29, 'list': 8, 'get': 4, 'retry': 29}
lab-report-analyzer: 29 nodes; entry-point reachable nodes {'analyze': 13, 'read': 4, 'review': 12}
lab-explainer: 44 nodes; entry-point reachable nodes {'trend': 6, 'generate': 24, 'explanation_read': 4, 'decide': 10}
Generated 3 workflow exports and 3 operation-specific Postman collections (UNTESTED).
```

### Workflow static checker

Command: `python n8n/scripts/check_n8n_exports.py n8n/workflows/document-processing.json n8n/workflows/lab-report-analyzer.json n8n/workflows/lab-explainer.json`

```text
document-processing.json: nodes=70 types={'n8n-nodes-base.webhook': 4, 'n8n-nodes-base.httpRequest': 13, 'n8n-nodes-base.respondToWebhook': 31, 'n8n-nodes-base.if': 7, 'n8n-nodes-base.postgres': 10, 'n8n-nodes-base.set': 1, 'n8n-nodes-base.extractFromFile': 2, 'n8n-nodes-base.merge': 2}
  entry proposed-medical-documents-process: nodes=29
  entry proposed-medical-documents-list: nodes=8
  entry proposed-medical-documents-get: nodes=4
  entry proposed-medical-documents-retry: nodes=25
PASS /mnt/data/round3_work/MedAssist_AI/n8n/workflows/document-processing.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
lab-explainer.json: nodes=44 types={'n8n-nodes-base.webhook': 4, 'n8n-nodes-base.postgres': 8, 'n8n-nodes-base.respondToWebhook': 21, 'n8n-nodes-base.httpRequest': 8, 'n8n-nodes-base.if': 3}
  entry proposed-lab-trend-read: nodes=6
  entry proposed-lab-explanation-generate: nodes=24
  entry proposed-lab-explanation-read: nodes=4
  entry proposed-lab-explanation-decide: nodes=10
PASS /mnt/data/round3_work/MedAssist_AI/n8n/workflows/lab-explainer.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
lab-report-analyzer.json: nodes=29 types={'n8n-nodes-base.webhook': 3, 'n8n-nodes-base.respondToWebhook': 14, 'n8n-nodes-base.postgres': 5, 'n8n-nodes-base.httpRequest': 5, 'n8n-nodes-base.set': 1, 'n8n-nodes-base.if': 1}
  entry proposed-lab-report-analyze: nodes=13
  entry proposed-lab-extractions-read: nodes=4
  entry proposed-lab-extraction-review: nodes=12
PASS /mnt/data/round3_work/MedAssist_AI/n8n/workflows/lab-report-analyzer.json: Postgres + GATEWAY_URL + LOGIC_URL present; integration error outputs connected; origin validation enforced; no Pyodide or hard-coded secrets
PASS referenced webhook paths: 11 smoke/Postman paths are defined and unique
```

### Response/sample/Postman shape checker

Command: `python n8n/scripts/check_response_shapes.py`

```text
PASS medical_document.json
PASS lab_extraction.json
PASS validated_observation.json
PASS explanation.json
PASS Postman happy-path response examples: 12 strict JSON object(s); operation-specific folders and closed response shapes
```

### Python unit tests

Command: `python -m pytest -q n8n/logic n8n/logic-service n8n/ocr-service n8n/mock-gateway`

```text
.....................                                                    [100%]
22 passed in 0.26s
```

### Python compilation

Command:

```bash
python -m py_compile n8n/build_workflows.py n8n/logic/lab_logic.py n8n/logic-service/logic_service.py n8n/logic-service/test_logic_service.py n8n/mock-gateway/mock_gateway.py n8n/scripts/check_n8n_exports.py n8n/scripts/check_response_shapes.py n8n/scripts/e2e_smoke.py n8n/scripts/make_credentials.py n8n/ocr-service/ocr_app.py
```

Actual output: no stdout; exit status 0. `sh -n n8n/init-n8n-db.sh` also exited 0 with no stdout.

### Credential generator structure check

Command used dummy local values:

```text
Wrote credentials.generated.json with 2 credentials. UNTESTED n8n import format; file contains secrets and is git-ignored.
PASS generated credential structure: 2 entries, workflow-matching IDs, correct names/types/header; dummy secrets not displayed
```

The generated file was deleted immediately after this check.

### Compose YAML and JSON parsing

```text
PASS docker-compose.yml YAML parse: postgres, logic-service, mock-gateway, ocr-service, n8n, n8n-import
PASS JSON parse document-processing.json: 70 nodes
PASS JSON parse lab-explainer.json: 44 nodes
PASS JSON parse lab-report-analyzer.json: 29 nodes
PASS Postman JSON parse document-processing.postman_collection.json: 4 operation folders
PASS Postman JSON parse lab-explainer.postman_collection.json: 4 operation folders
PASS Postman JSON parse lab-report-analyzer.postman_collection.json: 3 operation folders
```

## 10. Explicitly UNTESTED

- n8n container startup, owner setup, credential import, workflow import, credential linking, activation and webhook execution.
- Docker image builds, `docker compose up`, container-to-container DNS/HTTP and OCR service startup.
- PostgreSQL schema creation, idempotent re-run, trigger behavior, seed load, SQL syntax/parameter execution and query result shapes.
- Postman requests/collection runs.
- `scripts/e2e_smoke.py` compose end-to-end sequence.
- Actual PDF Extract From File operation, OCR on a valid image/scanned PDF, and OCR language-pack behavior.
- Nourhan's real knowledge-search endpoint and gateway/approval integration.

## 11. Remaining gaps / stubs

| File / node | Remaining issue; status |
|---|---|
| `n8n/workflows/document-processing.json` — `Retry source is PDF` / `OCR retry image` | Retry still does not route an empty selectable-PDF extraction to OCR. UNTESTED. |
| `n8n/workflows/document-processing.json` — post-upload OCR/classification/logic error branches | Source-download failure persists `failed` with the safe exact message. Not every later OCR/classification error persists a failed document state. UNTESTED. |
| `n8n/workflows/document-processing.json` — retry background errors | Not every retry processing failure persists a failed document status/error message. UNTESTED. |
| `n8n/workflows/lab-report-analyzer.json` — `Load extracted document text` | Analyze responds 202 first; a missing document/text row does not yet create a dedicated failure readback state. UNTESTED. |
| `n8n/workflows/lab-report-analyzer.json` — `Load result and review state` | Missing result needs an explicit 404 branch before review logic. UNTESTED. |
| `n8n/workflows/lab-explainer.json` — `Load verified explanation input` | Missing extraction row still needs a distinct not-found branch; pending rows are rejected by the logic service. UNTESTED. |
| `n8n/workflows/lab-explainer.json` — background Respond nodes after the initial 202 | The row update to `failed` is authored, but behavior of downstream Respond-to-Webhook nodes after the first 202 must be verified in n8n. UNTESTED. |
| `n8n/workflows/lab-explainer.json` — `Update explanation review state` | `edit` saves the edited English text and preserves `pending`; Karim must confirm intended edit/review lifecycle. UNTESTED. |
| `n8n/scripts/make_credentials.py` / `n8n/docker-compose.yml` | Credential export format and CLI import order are documented assumptions; n8n import is UNTESTED. |
| `n8n/schema.sql` / `n8n/workflows/*.sql` | Idempotent schema and matching copies now use `medical_documents` / `lab_validated_observations`; SHA-256 copies match; PostgreSQL execution UNTESTED. |

## 12. PROVISIONAL choices and owner confirmations

### PROVISIONAL choices

- All workflow paths remain `proposed-*`; they are not approved contract endpoint IDs.
- `KNOWLEDGE_SEARCH_URL` local default is `http://mock-gateway:8082/knowledge-search`; real value must be Nourhan's `/webhook/knowledge-search` endpoint.
- `lab_explanation` remains the provisional approval `entity_type`.
- `reviewer_id` supplied by the lab review request remains test-only; production gateway must derive reviewer identity.
- Report date is sourced from the mock AI extraction/classification output.
- Confidence threshold `0.8` and canonical key/unit normalization remain carried-over engineering proposals, not clinically approved values.
- `ALLOWED_FILE_ORIGIN` must exactly match the origin of `GATEWAY_URL`.
- App data database is `medassist`; n8n metadata database is `n8n`.

### Mahmoud must confirm

- Final webhook paths/IDs, methods, request/response shapes, status and error mapping for all C1–C12 endpoints.
- `GATEWAY_URL`, gateway authentication, `/api/llm`, `/api/audit`, `/api/approvals` behavior, file URL signing/lifetime, file size/MIME validation, malware scanning, and retry/idempotency rules.
- `report_date` provenance, confidence meaning/cutoff, canonical test keys, unit normalization, and database ownership/migration strategy with Person 1.

### Karim must confirm

- `lab_explanation` approval entity type; approve/edit/reject lifecycle; reviewer identity; approval response/readback; audit event names; server-side patient visibility enforcement.

### Nourhan must confirm

- Exact real `KNOWLEDGE_SEARCH_URL` (her n8n `/webhook/knowledge-search` URL), N1 request body/auth/header, response envelope and source fields, answerability/relevance policy, Arabic/English availability. Confirm test-name-only query is sufficient and contains no patient data/values.

### Person 1 / database owner must confirm

- Shared `documents` and `observations` schemas, patient FK constraints, migration ownership, immutable text/evidence persistence, and the proposed `medical_documents` / `lab_validated_observations` mapping in `SCHEMA_RECONCILIATION.md`.

## 13. Exact local import/run steps

1. `cd n8n`.
2. `cp .env.example .env`; set unique `POSTGRES_PASSWORD`, `N8N_ENCRYPTION_KEY` (32+ chars), and `MEDASSIST_WEBHOOK_KEY`. Set `GATEWAY_URL` and `ALLOWED_FILE_ORIGIN` to matching origins. For the local mock rig, keep `KNOWLEDGE_SEARCH_URL=http://mock-gateway:8082/knowledge-search`.
3. Generate credentials using the same environment values:

   ```bash
   set -a && . ./.env && set +a
   python scripts/make_credentials.py
   ```

4. Start services: `docker compose up --build -d`.
5. Complete n8n owner setup at `http://localhost:5678`. Then run `docker compose --profile import run --rm n8n-import`; this one-shot service imports credentials first, then all three workflow JSONs.
6. Verify credentials named `medassist-postgres` and `medassist-webhook-key` are linked by the stable IDs in the exports. Review each SQL parameter and expression. Workflows import inactive; activate only on the synthetic local stack.
7. Import the three Postman collections. Set `n8n_base_url=http://localhost:5678` and `medassist_webhook_key`. Run document processing, lab analyzer, then explainer. In the explainer collection, run generate then repeat the read poll request until `generation_status=ready` or `failed`.
8. Run `MEDASSIST_WEBHOOK_KEY='<same local key>' python scripts/e2e_smoke.py` from the project root after all workflows are active.
9. For a clean local reset, `docker compose down -v` then repeat credential generation, `docker compose up --build -d`, owner setup and the import profile. The `n8n` database init script runs only on a fresh PostgreSQL volume.

## 14. File-by-file inventory and true status

| File | Status |
|---|---|
| `n8n/.env.example` | Template updated with `KNOWLEDGE_SEARCH_URL`, `ALLOWED_FILE_ORIGIN` and `POSTGRES_*`; values are examples only. |
| `n8n/.gitignore` | Added; excludes `.env`, generated credentials, Python caches and pytest cache. |
| `n8n/CONTRACT_CHANGE_REQUESTS.md` | Existing provisional contract questions retained; owner decisions pending. |
| `n8n/N8N_REPORT.md` | This report; updated with Round 4 fixes, file inventory and actual command outputs. |
| `n8n/OPEN_DECISIONS.md` | Updated with Nourhan URL/body/auth and origin/database decisions; confirmation pending. |
| `n8n/README.md` | Updated route table, async polling, URL-origin security, credentials import, env vars and database instructions; runtime steps UNTESTED. |
| `n8n/TEST_PLAN.md` | Updated test, security, async polling and credential setup steps; Compose/Postman/E2E UNTESTED. |
| `n8n/build_workflows.py` | Executed; generated all exports/collections; all six audit nodes use the exact Part 5.5 seven-key body and the decide update reads gateway `review_status`; all Postgres SQL uses `medical_documents` / `lab_validated_observations`. |
| `n8n/docker-compose.yml` | YAML parse PASS; Docker build/start and the `n8n-import` profile/CLI imports UNTESTED. |
| `n8n/init-n8n-db.sh` | Added to create separate `n8n` metadata DB; PostgreSQL execution UNTESTED. |
| `n8n/requirements-dev.txt` | Pinned pytest/FastAPI/httpx/Pillow/pytesseract/pdf2image/multipart and added pinned ReportLab for fixture generation; dependency installation was not run in this round. |
| `n8n/schema.sql` | Updated bilingual/generation columns and indexes; namespaced to `medical_documents` and `lab_validated_observations`; identical to each per-workflow SQL file; PostgreSQL execution UNTESTED. |
| `n8n/seed.sql` | Synthetic seed updated to insert into `medical_documents`; PostgreSQL execution UNTESTED. |
| `n8n/logic/lab_logic.py` | Added TSH canonical-key alias; covered by passing Python unit suite. |
| `n8n/tests/test_lab_logic.py` | Added TSH alias regression; executed in passing pytest suite. |
| `n8n/logic-service/logic_service.py` | Updated file-origin validation; pure service unit tests PASS; HTTP/container runtime UNTESTED. |
| `n8n/logic-service/test_logic_service.py` | Added six URL-origin cases and direct validated-observation endpoint coverage; executed in passing pytest suite. |
| `n8n/logic-service/Dockerfile` | Retained; image build UNTESTED. |
| `n8n/mock-gateway/mock_gateway.py` | Enforces seven-key audit contract and returns 200 `{audit_id}`; approval response matches Part 5.4; LLM responses include model; file routes serve raw bytes with MIME; unit tests PASS; container runtime UNTESTED. |
| `n8n/mock-gateway/test_mock_gateway.py` | Tests exact audit/approval response shapes and HTTP PDF/PNG byte signatures/content types; executed in passing pytest suite. |
| `n8n/mock-gateway/Dockerfile` | Updated to copy `n8n/fixtures/` into the image; Docker build UNTESTED. |
| `n8n/mock-gateway/fixtures/synthetic-cbc-report.pdf` | Synthetic fixture retained; PDF extraction through n8n UNTESTED. |
| `n8n/ocr-service/ocr_app.py` | Updated to retain PDF page separators; actual local OCR was executed by the accuracy evaluator; container/service runtime UNTESTED. |
| `n8n/ocr-service/test_ocr_service.py` | Updated dependency/Tesseract skip behavior; executed in passing pytest suite in this environment. |
| `n8n/ocr-service/requirements.txt` | Runtime OCR dependencies retained; Docker/pip install UNTESTED. |
| `n8n/ocr-service/Dockerfile` | Retained; image build and Tesseract language packs UNTESTED. |
| `n8n/samples/medical_document.json` | Response-shape checker PASS. |
| `n8n/samples/lab_extraction.json` | Response-shape checker PASS. |
| `n8n/samples/validated_observation.json` | Response-shape checker PASS. |
| `n8n/samples/explanation.json` | Response-shape checker PASS. |
| `n8n/SCHEMA_RECONCILIATION.md` | Added; maps `medical_documents` / `lab_validated_observations` to Person 1's shared data concepts and lists Mahmoud's required confirmations. |
| `n8n/scripts/generate_synthetic_reports.py` | Added and executed; generates 4 PDFs and 3 images from existing synthetic ground-truth JSON. |
| `n8n/scripts/run_accuracy_eval.py` | Added and executed; OCR + mock LLM + logic parser; 7 fixtures, 210 comparisons, 177 exact, 33 mismatches. Real gateway mode UNTESTED. |
| `n8n/fixtures/*` | Generated 3 selectable PDFs, 1 scanned PDF, 2 PNGs, 1 JPG, manifest and CBC image ground-truth subset; signatures verified. |
| `n8n/tests/test_synthetic_fixtures.py` | Added; manifest counts and PDF/PNG/JPEG signatures verified in pytest. |
| `docs/marwan/ACCURACY_REPORT.md` | Replaced hand-written comparison with the actual OCR + mock LLM plumbing evaluation; provenance and every mismatch included. |
| `n8n/scripts/check_n8n_exports.py` | Executed; also enforces exactly seven audit keys, prohibits clinical audit fields and stale shared-table references; all exports PASS. |
| `n8n/scripts/check_response_shapes.py` | Executed; 4 samples and 12 Postman response examples PASS. |
| `n8n/scripts/e2e_smoke.py` | Updated to poll async explanation generation; Python compile PASS; Compose E2E UNTESTED. |
| `n8n/scripts/make_credentials.py` | Added; ran with dummy values and verified two credential structures; n8n import UNTESTED. |
| `n8n/workflows/document-processing.json` | Generated; 70 nodes; static check PASS; n8n runtime UNTESTED. |
| `n8n/workflows/document-processing.sql` | Synchronized with `schema.sql`; PostgreSQL execution UNTESTED. |
| `n8n/workflows/document-processing.postman_collection.json` | 4 operation folders; JSON/shape checks PASS; requests UNTESTED. |
| `n8n/workflows/document-processing.README.md` | Updated retry URL-origin validation and remaining limitations; runtime UNTESTED. |
| `n8n/workflows/lab-report-analyzer.json` | Generated; 29 nodes; static check PASS; n8n runtime UNTESTED. |
| `n8n/workflows/lab-report-analyzer.sql` | Synchronized with `schema.sql`; PostgreSQL execution UNTESTED. |
| `n8n/workflows/lab-report-analyzer.postman_collection.json` | 3 operation folders; JSON/shape checks PASS; requests UNTESTED. |
| `n8n/workflows/lab-report-analyzer.README.md` | Retained; runtime and SQL behavior UNTESTED. |
| `n8n/workflows/lab-explainer.json` | Generated; 44 nodes; includes distinct explanation read and respond-first generate; static check PASS; n8n runtime UNTESTED. |
| `n8n/workflows/lab-explainer.sql` | Synchronized with `schema.sql`; PostgreSQL execution UNTESTED. |
| `n8n/workflows/lab-explainer.postman_collection.json` | 4 operation folders; includes async generation poll and explanation visibility cases; JSON/shape checks PASS; requests UNTESTED. |
| `n8n/workflows/lab-explainer.README.md` | Updated distinct read path, `KNOWLEDGE_SEARCH_URL`, async generation and owner confirmations; runtime UNTESTED. |

**Final status:** Round 3 and Round 4 source-level defect groups have been addressed in the authored code/exports. The local Python/static/OCR fixture checks passed as shown. n8n credential/workflow import, Docker, PostgreSQL, Postman and Compose E2E are still **UNTESTED**. The real gateway file-serving behavior, real gateway/Ollama evaluation, and Person 1 schema reconciliation are also **UNTESTED**. Do not activate this package against real data until runtime validation and owner confirmations are complete.
