# MedAssist Marwan n8n package

**Status: UNTESTED IN N8N / UNTESTED WITH POSTGRES / UNTESTED WITH DOCKER COMPOSE.** The local Python unit suites and static JSON checks listed in `N8N_REPORT.md` were executed. Do not activate these workflows against real data.

## Architecture

- `workflows/*.json` are generated only by `build_workflows.py`; do not hand-edit exports.
- Python business rules stay in `logic/lab_logic.py` and the pure HTTP adapter in `logic-service/logic_service.py`. n8n calls `LOGIC_URL`; no Pyodide or Python Code nodes are used.
- `mock-gateway/mock_gateway.py` provides deterministic synthetic `/api/llm`, `/api/audit`, `/api/approvals`, N1-shaped `/knowledge-search`, and synthetic file-download routes. In the local rig, `KNOWLEDGE_SEARCH_URL` defaults to `http://mock-gateway:8082/knowledge-search`; in the integrated environment it must be Nourhan's n8n webhook URL ending in `/webhook/knowledge-search` (exact host/path/body/auth still require her confirmation).
- `ocr-service/ocr_app.py` handles PNG/JPG and scanned PDF with local Tesseract `eng+ara`. Selectable PDFs use n8n Extract From File first.
- SQL is parameterized using Postgres node `queryReplacement`; `schema.sql` is the shared idempotent proposal. It creates only `medical_documents` and `lab_validated_observations`, not Person 1-owned `documents` / `observations`; see `SCHEMA_RECONCILIATION.md`. Per-workflow SQL files are identical copies to keep them aligned.
- `seed.sql` contains synthetic-only test rows and is loaded only by the local compose stack. `scripts/generate_synthetic_reports.py` generates 3 selectable-text PDFs, 1 scanned PDF and 3 PNG/JPG fixtures under `fixtures/`; the mock gateway serves those files as raw bytes with their actual MIME type.

## Workflow entry points

All routes are **PROVISIONAL** (not approved API contract endpoint IDs). Do not expose these outside the local test stack.

| Workflow | Operation | Provisional webhook path | Main behavior |
|---|---|---|---|
| document-processing | process | `proposed-medical-documents-process` | Validate, insert uploaded row, respond 202, download, PDF extract/OCR, classify, logic-validate, persist immutable text/category/page count, audit IDs |
| document-processing | list | `proposed-medical-documents-list` | Parameterized patient/category/status filters, limit/offset and total |
| document-processing | get | `proposed-medical-documents-get` | Document read with `DOCUMENT_NOT_FOUND` 404 |
| document-processing | retry | `proposed-medical-documents-retry` | Failed-only reset, 409 otherwise, re-download/re-extract/reclassify |
| lab-report-analyzer | analyze | `proposed-lab-report-analyze` | Respond 202 first, load text, LLM extraction, logic parse/uncertainty validation, insert immutable results + review state, audit IDs |
| lab-report-analyzer | read | `proposed-lab-extractions-read` | Document result rows and review state/version |
| lab-report-analyzer | review | `proposed-lab-extraction-review` | Logic state machine, optimistic version check, one-statement update + append-only decision, audit IDs |
| lab-explainer | trend | `proposed-lab-trend-read` | Verified view only, logic mixed-unit/date/order/range/text-alt processing |
| lab-explainer | generate | `proposed-lab-explanation-generate` | Verified-only input, insert generating draft, immediate 202, test-name-only N1 retrieval, bilingual LLM output validated against retrieved passages, background status ready/failed |
| lab-explainer | explanation_read | `proposed-lab-explanation-read` | Real explanation readback: all declared fields; doctor can poll generating/ready; patient audience receives 403 unless approved; NO_SOURCES_FOUND is 422 |
| lab-explainer | decide | `proposed-lab-explanation-decide` | Provisional `lab_explanation` gateway approval, maps gateway error status/body, updates status and audits IDs |

## n8n node versions used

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

No Code node is present. Every Postgres and HTTP Request node has `onError: continueErrorOutput`; its error output is connected to a safe Respond node. Execution success/error data saving is disabled in the workflow settings.

## Start locally (after environment setup)

1. Copy `n8n/.env.example` to `n8n/.env` and replace all secrets with local random values. Keep `.env` and generated credentials out of source control.
2. Generate the credential import file from the same environment values:

   ```bash
   cd n8n
   cp .env.example .env
   # Edit .env: POSTGRES_PASSWORD, N8N_ENCRYPTION_KEY (32+ chars), MEDASSIST_WEBHOOK_KEY
   set -a && . ./.env && set +a
   python scripts/make_credentials.py
   ```

3. Start the stack: `docker compose up --build -d`. Open `http://localhost:5678` and complete n8n owner setup first.
4. Run the one-shot import service: `docker compose --profile import run --rm n8n-import`. Its command imports `credentials.generated.json` first, then the three workflow exports. This ordering is intentional because n8n CLI imports require an initialized owner/user.
5. The credential generator assumes the n8n CLI `import:credentials` JSON shape: a JSON array of objects with `id`, `name`, `type`, and `data`; Postgres uses type `postgres`, Header Auth uses `httpHeaderAuth` with `data.name = X-MedAssist-Key`. The credential IDs in the generated workflows match the fixed local IDs emitted by the script. **This import format and CLI behavior are UNTESTED in n8n.**
6. Confirm credentials are present under `medassist-postgres` and `medassist-webhook-key`, and confirm imported workflows are inactive. Review node expressions/SQL mappings, then activate manually. Never activate against a non-synthetic environment.
7. The active webhook URLs are `http://localhost:5678/webhook/<provisional-path>`.

The app tables are stored in PostgreSQL database `medassist`; n8n's own users, credentials and execution metadata use a separate `n8n` database created by `init-n8n-db.sh`. The init script only runs when the `medassist_pg` volume is first initialized. `docker compose down -v` removes both local databases and the n8n volume.

## Environment variables

| Variable | Used for |
|---|---|
| `GATEWAY_URL` | Mock gateway or approved gateway base URL |
| `LOGIC_URL` | Pure Python business logic HTTP service |
| `OCR_URL` | Local OCR sidecar |
| `KNOWLEDGE_SEARCH_URL` | Local mock `http://mock-gateway:8082/knowledge-search`; production value must be Nourhan's n8n `/webhook/knowledge-search` URL |
| `ALLOWED_FILE_ORIGIN` | Exact scheme/host/port origin permitted for source-file downloads; must equal the origin of `GATEWAY_URL` |
| `MEDASSIST_WEBHOOK_KEY` | Header Auth credential and internal mock gateway header |
| `POSTGRES_DB` / `POSTGRES_USER` | App database/user (`medassist` defaults); n8n metadata uses a separately initialized `n8n` database |
| `POSTGRES_PASSWORD` | Local PostgreSQL and generated `medassist-postgres` credential |
| `N8N_ENCRYPTION_KEY` | n8n credential encryption |

The workflow JSON uses env-derived service URLs or a submitted/stored file URL. Source-file requests attach `X-MedAssist-Key` only after the logic service validates the URL origin against `ALLOWED_FILE_ORIGIN`; retry URLs are revalidated before download. It contains no hard-coded credential values or real provider URLs.

## Local checks

```bash
python -m pytest -q n8n/logic n8n/logic-service n8n/ocr-service n8n/mock-gateway n8n/tests
python n8n/scripts/check_n8n_exports.py n8n/workflows/document-processing.json n8n/workflows/lab-report-analyzer.json n8n/workflows/lab-explainer.json
python n8n/scripts/check_response_shapes.py
python n8n/scripts/generate_synthetic_reports.py
python n8n/scripts/run_accuracy_eval.py
python -m py_compile n8n/build_workflows.py n8n/logic/lab_logic.py n8n/logic-service/logic_service.py n8n/mock-gateway/mock_gateway.py n8n/ocr-service/ocr_app.py n8n/scripts/check_n8n_exports.py n8n/scripts/check_response_shapes.py n8n/scripts/generate_synthetic_reports.py n8n/scripts/run_accuracy_eval.py n8n/scripts/e2e_smoke.py n8n/scripts/make_credentials.py
```

These checks do not import or execute workflows in n8n and do not execute SQL in PostgreSQL. OCR unit tests skip with an explicit reason if FastAPI/Pillow/pytesseract or the Tesseract executable is unavailable. The real output of the commands that were run is recorded in `N8N_REPORT.md`. The accuracy report provenance explicitly identifies OCR + mock LLM plumbing; to rerun against a real gateway/Ollama-backed model, set `MEDASSIST_WEBHOOK_KEY` and run `python n8n/scripts/run_accuracy_eval.py --gateway-url "$GATEWAY_URL"` (this writes a separate `docs/marwan/ACCURACY_REPORT.gateway.md` and does not overwrite the mock baseline).

## Postman and end-to-end

Import the three `workflows/*.postman_collection.json` collections into Postman. Set `n8n_base_url` to `http://localhost:5678`, `medassist_webhook_key` to the local key, and keep `mock_gateway_url` as `http://mock-gateway:8082` because n8n resolves that service name from inside Compose. Collections have operation-specific cases and strict closed-key response assertions. They are **UNTESTED** until sent against the compose stack.

After the workflows are activated, run:

```bash
MEDASSIST_WEBHOOK_KEY='<same local key>' python n8n/scripts/e2e_smoke.py
```

The smoke runner polls document/extraction state, then verifies, corrects, re-verifies, flags, trends, generates a pending explanation, confirms patient 403, approves, and confirms patient 200. The compose end-to-end run was **NOT EXECUTED** in this environment.

## Provisional choices requiring approval

See `OPEN_DECISIONS.md` and `CONTRACT_CHANGE_REQUESTS.md`. In particular, endpoint paths, request/response contracts, `reviewer_id` source, gateway approval entity type, knowledge-search webhook URL, DB ownership/columns, and report-date semantics must be confirmed before use.
