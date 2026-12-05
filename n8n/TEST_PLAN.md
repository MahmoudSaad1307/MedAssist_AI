# Test plan — UNTESTED in n8n/PostgreSQL/Compose

## 1. Local Python unit tests

Run:

```bash
python -m pytest -q n8n/logic n8n/logic-service n8n/ocr-service n8n/mock-gateway n8n/tests
```

Covers pure parsing, source excerpt verification, uncertain retention, review version/state transitions, immutable evidence behavior, verified observation filtering, mixed-unit refusal, date ordering, text alternatives, explanation input/output/source validation, deterministic mock gateway output/failure modes, audit/approval behavior, file allowlisting, and OCR input rejection. The separate accuracy command below runs actual local Tesseract OCR against generated synthetic PDFs/images when the executable and language packs are installed.

## 2. Generated workflow static checks

```bash
python n8n/build_workflows.py
python n8n/scripts/check_n8n_exports.py n8n/workflows/document-processing.json n8n/workflows/lab-report-analyzer.json n8n/workflows/lab-explainer.json
python n8n/scripts/check_response_shapes.py
```

The export checker checks unique node names, typeVersion presence, required Postgres and env-based HTTP integration nodes, parameterized Postgres replacements, error outputs wired to Respond, provisional webhook auth/path, no Pyodide Python nodes, no oversized Code nodes, no hard-coded URL/key/secret, and prints workflow/entry-point node counts. The response checker validates four synthetic Zod-shape sample payloads and every Postman happy-path JSON example for one-object/exact-key shape. It also checks all audit bodies have exactly the seven Part 5.5 keys and SQL never references Person 1-owned `documents` / `observations` relations.

## 3. Generate fixtures and evaluate extraction plumbing

```bash
python n8n/scripts/generate_synthetic_reports.py
python n8n/scripts/run_accuracy_eval.py
```

The generator uses the existing synthetic ground-truth JSON to create 3 selectable-text PDFs, 1 raster-scanned PDF, 2 PNGs and 1 JPG. The mock gateway serves the generated files as raw bytes with their MIME type. The baseline report is `docs/marwan/ACCURACY_REPORT.md`; its provenance explicitly says OCR + mock LLM and that it measures plumbing, not model quality. To run against the real gateway (configured to use Ollama if desired), set `MEDASSIST_WEBHOOK_KEY` and run `python n8n/scripts/run_accuracy_eval.py --gateway-url "$GATEWAY_URL"`; this writes `docs/marwan/ACCURACY_REPORT.gateway.md` separately.

## 4. Local Compose integration (NOT RUN)

1. `cd n8n`; copy `.env.example` to `.env`; set unique local secrets and keep `ALLOWED_FILE_ORIGIN` equal to the origin of `GATEWAY_URL`.
2. Run `set -a && . ./.env && set +a && python scripts/make_credentials.py` to generate the local secret-bearing import file. The credential JSON format and n8n CLI import are **UNTESTED**.
3. Run `docker compose up --build -d`; app data uses database `medassist`; n8n metadata uses separate database `n8n`.
4. Complete n8n owner setup, then run `docker compose --profile import run --rm n8n-import`; this imports credentials before workflows. Verify credential names and stable IDs.
5. Inspect SQL queries/parameters and every error branch. Activate the three workflows only in this synthetic local stack.
6. Run Postman collections in this order: document-processing, lab-report-analyzer, lab-explainer. For explanation generation, repeat the read poll request until ready or failed.
7. Run `MEDASSIST_WEBHOOK_KEY=... python scripts/e2e_smoke.py`.

## 5. Expected safety assertions

- `UNSUPPORTED_FILE_TYPE` explicitly says PDF, PNG or JPG.
- Uncertain verification without acknowledgement is rejected.
- Stale review version is 409; correcting a verified extraction invalidates verification; flag requires a reason and clears verified values.
- Only verified, dated, unit-bearing observations appear in `lab_validated_observations`; flagged/pending/corrected rows do not.
- Trend refuses mixed units and provides a text alternative.
- No answerable passages are stored as `generation_status='failed'`, `generation_error_code='NO_SOURCES_FOUND'`; the explanation read endpoint returns 422 and no generated text.
- Explanation generation inserts an empty `generating`/`pending` row and responds 202 before knowledge retrieval/LLM; poll `proposed-lab-explanation-read` as doctor until `generation_status='ready'` or `failed`.
- File download URLs must use the configured gateway origin; other hosts, ports, schemes, userinfo and decoded path traversal are rejected before the shared key header is sent.
- Pending/rejected explanation is not patient-visible; approved explanation is.
- Errors and audit payloads do not contain extracted values or source excerpts.
- Review decisions are append-only and original extraction evidence is protected by triggers.

## 6. Not executed

No n8n import/activation, credential CLI import, Docker build/start, PostgreSQL migration/seed, HTTP integration, Postman collection run, or compose E2E was executed here. Those artifacts remain **UNTESTED** regardless of the passing Python/static checks.
