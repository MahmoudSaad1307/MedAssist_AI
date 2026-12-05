# Marwan — Proposed Files & Lab Results Contract

> **STATUS: PROPOSED — NOT APPROVED.** This document describes frontend capabilities only. It does not assign endpoint IDs, HTTP paths, webhook names, credentials, or a live integration. Do not register anything in `src/core/api/endpoints.config.ts` or build n8n workflows from this proposal until Mahmoud and the relevant owners approve it.

## Contract-wide rules

- Follow `api-contract.md` Part 2: snake_case fields, string IDs, one JSON object per response, all declared fields present (`null` when empty), no extra fields, and the existing `{ error, code, details? }` error shape.
- All records and test reports in this implementation are synthetic.
- Original uploaded file bytes, original extracted text, `extracted.value_text`, `extracted.value_number`, `extracted.unit`, `reference_range`, `source_excerpt`, and `source_page` are immutable after extraction. Reviews are appended as decisions; a correction never rewrites OCR evidence.
- A result is eligible for trends/explanations only when its review state is `verified` and it has a numeric verified value, a canonical test key, a unit, and an observed date.
- Explanations remain `pending` until Karim's approval service approves them. Only `approved` explanations may be patient-visible.
- Never include lab values, source excerpts, patient names, or other health details in errors or audit metadata.

## Proposed shared types

The following are the frontend wire/domain shapes implemented in `models/medical-records.ts`. They remain proposals until the contract owner accepts them.

### Medical document

```json
{
  "document_id": "mdoc_demo_001",
  "patient_id": "patient_demo_001",
  "file_name": "sample-report.pdf",
  "size_bytes": 248000,
  "category": "laboratory",
  "status": "needs_review",
  "uploaded_at": "2026-11-06T09:15:00+02:00",
  "page_count": 2,
  "error_message": null
}
```

Proposed `category`: `laboratory | imaging | medication | clinical_history`.
Proposed `status`: `uploaded | processing | needs_review | validated | failed`.

### Lab extraction and review

```json
{
  "result_id": "lab_demo_001",
  "document_id": "mdoc_demo_001",
  "patient_id": "patient_demo_001",
  "test_name": "Hemoglobin",
  "canonical_test_key": "hemoglobin",
  "report_date": "2026-11-06",
  "extracted": { "value_text": "13.8", "value_number": 13.8, "unit": "g/dL" },
  "reference_range": { "low": 12, "high": 16, "text": "12.0 - 16.0 g/dL" },
  "source_page": 1,
  "source_excerpt": "Hemoglobin .......... 13.8 g/dL     Reference range: 12.0 - 16.0",
  "confidence": 0.97,
  "is_uncertain": false,
  "review": {
    "status": "pending",
    "verified": null,
    "flag_reason": null,
    "acknowledged_uncertain": false,
    "reviewed_by": null,
    "reviewed_at": null
  },
  "version": 1
}
```

Proposed review states: `pending | verified | corrected | flagged`. `review.verified` is a separate reviewed-value object (`value_number`, `unit`, `low`, `high`) and is never populated for a flagged result. A correction is not verified: it changes review state to `corrected`, increments `version`, and requires a later explicit verify action. Any edit after verification clears the prior reviewer/timestamp and makes the value ineligible until re-verified.

`confidence` is a nullable number in `[0,1]` in the frontend schema. The threshold for low confidence is currently a local proposal (`0.8`), not an agreed clinical threshold. `is_uncertain`, missing confidence, low confidence, or an unparseable numeric value requires an explicit acknowledgement recorded in `review.acknowledged_uncertain` before verification.

### Validated observation

```json
{
  "observation_id": "obs_lab_demo_001",
  "patient_id": "patient_demo_001",
  "document_id": "mdoc_demo_001",
  "result_id": "lab_demo_001",
  "canonical_test_key": "hemoglobin",
  "test_name": "Hemoglobin",
  "value_number": 13.8,
  "unit": "g/dL",
  "low": 12,
  "high": 16,
  "observed_on": "2026-11-06",
  "range_status": "within_range"
}
```

Proposed `range_status`: `below_range | within_range | above_range | unknown`. Range edges are inclusive. Missing/inverted ranges and non-finite values resolve to `unknown`. `report_date` on the extraction is the collection/report date printed on the source report (`YYYY-MM-DD | null`), not the upload timestamp or doctor review timestamp. The pure selector uses this field for `observed_on` and excludes records with `report_date: null` from historical trend data. The date field is proposed and must be approved by Mahmoud before live integration.

### Explanation and sources

```json
{
  "explanation_id": "explanation_demo_001",
  "patient_id": "patient_demo_001",
  "document_id": "mdoc_demo_001",
  "language": "en",
  "text": "Draft explanation based only on retrieved source passages.",
  "sources": [
    {
      "document_id": "knowledge_demo_001",
      "title": "Synthetic laboratory reference guide",
      "organization": "Demonstration Library",
      "year": 2025,
      "page": 12,
      "topic": "laboratory reference interpretation",
      "url": null
    }
  ],
  "review_status": "pending",
  "reviewed_by": null,
  "reviewed_at": null
}
```

The source object reuses the shared source shape in `api-contract.md` Part 4. The model must not write a draft when retrieval returns no reliable source (`NO_SOURCES_FOUND`).

## Capability proposals C1–C12

No route, endpoint ID, or webhook name is assigned below.

| Capability | Proposed request | Proposed response | Notes / owner decision |
|---|---|---|---|
| **C1 Upload bytes** | File bytes plus authenticated patient context; exact multipart/chunked/upload-URL envelope TBD | `{ "file_id": "...", "file_name": "...", "size_bytes": 0, "file_url": null }` | Mahmoud: transport, MIME allow-list, maximum size, virus scan, retention, signed URL/proxy access, progress/cancel semantics. The frontend mock accepts PDF/PNG/JPG only; this is not yet a server limit. |
| **C2 Create processing job** | `{ "file_id": "...", "patient_id": "...", "category": null }` | `{ "document_id": "...", "status": "uploaded" }` with async `202` semantics | Decide auto-classification vs. user-selected category and idempotency. |
| **C3 List documents** | `{ "patient_id": "...", "category": null, "status": null, "page": 1, "page_size": 20 }` | `{ "items": [MedicalDocument], "total": 0 }` | New document status/category values must be accepted in contract Part 2.6. |
| **C4 Get document** | `{ "document_id": "..." }` | `MedicalDocument` plus an agreed original-file access reference | Decide whether original viewing uses a signed URL, gateway proxy, or page-image endpoint. |
| **C5 Retry failed processing** | `{ "document_id": "..." }` | `{ "document_id": "...", "status": "uploaded" }` | Permit retry only from `failed`; define conflict behavior for other statuses. |
| **C6 Read extractions** | `{ "document_id": "..." }` | `{ "items": [LabExtraction], "total": 0 }` | Include qualitative values, one-sided/missing ranges, source page/excerpt, confidence, uncertainty and version. Never silently coerce non-numeric values. |
| **C7 Submit extraction review** | `{ "patient_id": "...", "result_id": "...", "expected_version": 1, "decision": "verify", "edit": null, "flag_reason": null, "acknowledge_uncertain": false }` | Updated `LabExtraction` | Reviewer identity must be server-derived. Define append-only audit/history and stale-version response. Correction is not verification. |
| **C8 Read validated observations/trends** | `{ "patient_id": "...", "canonical_test_key": "..." }` | `{ "items": [ValidatedObservation], "total": 0 }` | Server must return only verified observations, one patient/test and canonicalized units. Define date semantics and unit normalization. |
| **C9 Generate explanation draft** | `{ "patient_id": "...", "document_id": "...", "language": "en" }` | `Explanation` with `review_status: "pending"` (or agreed async job envelope) | Reject non-validated input. Retrieval query must omit PHI and values. Only retrieved passages may ground the draft. Decide async/polling policy. |
| **C10 Read explanation + approval** | `{ "patient_id": "...", "document_id": "..." }` | `Explanation` or explicit `null` | Karim/Mahmoud: expose approval status and reviewer/time. Current S4 is write-only, so this read is not defined today. |
| **C11 Decide explanation** | `{ "explanation_id": "...", "decision": "approve", "reason": null }` | `{ "explanation": Explanation }` | Karim: define the approval `entity_type` (suggestion only: `lab_explanation`), edit semantics, server-side patient visibility, and whether an edit means approved. |
| **C12 Audit review/generation** | IDs only: `{ "actor": "...", "action": "lab_result_verified", "workflow_id": "...", "entity_type": "...", "entity_id": "...", "model": null, "prompt_version": null }` | `{ "audit_id": "..." }` | Karim/Mahmoud: confirm audit ownership/action names. Never send extracted values, source text, or patient names. `/api/llm` calls remain automatically audited per current contract. |

## Error codes

Existing contract codes that appear reusable: `INVALID_INPUT`, `UNAUTHORIZED`, `INTERNAL_ERROR`, `AI_INVALID_OUTPUT`, `AI_UNAVAILABLE`, `TIMEOUT`, `ENTITY_NOT_FOUND`, `ALREADY_REVIEWED`, `NO_SOURCES_FOUND`, `DOCUMENT_NOT_FOUND`, `FILE_NOT_FOUND`, `UNSUPPORTED_FILE_TYPE`.

Request Mahmoud's approval before introducing any new code. Candidate requests:

- `EXTRACTION_NOT_FOUND` — result ID not found.
- `VERSION_CONFLICT` — optimistic concurrency mismatch (preferred over overloading `ALREADY_REVIEWED`).
- `RESULT_NOT_VALIDATED` — explanation requested with non-verified observations.
- `PROCESSING_FAILED` — retryable document processing failure (the document status remains `failed`).
- `UPLOAD_TOO_LARGE` — only if a maximum upload size is agreed.

`UNSUPPORTED_FILE_TYPE` already exists, but its shared English fallback currently mentions DOCX/TXT and is knowledge-feature-specific. It should be corrected to PDF/PNG/JPG only after the team agrees on the common allow-list.

## Open questions for owners

### Mahmoud — gateway / contract / shared infrastructure
1. What is the upload transport and how is progress/cancellation reported?
2. What are the server-side file size/MIME limits and original-file access semantics?
3. Which IDs, paths, methods, status codes and webhook names are approved for C1–C12?
4. What is the authoritative confidence scale and threshold? Is `is_uncertain` supplied by the analyzer?
5. What is the canonical source of report/collection date and canonical test/unit normalization?
6. How are auth roles and reviewer identity enforced server-side?
7. Approve or reject the shared-file requests in `SHARED_CHANGES_REQUEST.md`.

### Karim — approval / audit
1. What approval `entity_type` represents a lab explanation?
2. How does the frontend read approval status after a decision?
3. Does `edit` approve the explanation, or must it return to pending?
4. Which audit actions cover verify/correct/flag and explanation generation/decision?
5. Is patient visibility enforced server-side as well as in the UI?

### Nourhan — RAG / education
1. How does the lab explainer obtain passages from the retrieval service?
2. Confirm the shared `Source` object and available Arabic/English source passages.
3. Confirm retrieval relevance cutoffs and `NO_SOURCES_FOUND` behavior.
4. Confirm no PHI or lab values are included in retrieval queries.

## Current implementation boundary

The current frontend implementation is mock-only. `executeApiCall` is used with an unregistered empty endpoint key so it defaults to mock and still applies shared Dev Panel latency/forced errors. The HTTP adapter intentionally rejects as unavailable until the contract is approved. This workaround should be replaced by a shared explicit mock-only runner helper; see `SHARED_CHANGES_REQUEST.md`.


### Proposed report date field (not approved)

Add `report_date: YYYY-MM-DD | null` to each lab extraction. This is the collection/report date printed on the source report, not the upload timestamp or doctor review timestamp. Validated observations use this date as `observed_on`; records without it remain reviewable but are excluded from historical trend charts until a date is supplied by an approved workflow. This field is a proposal only and requires contract-owner approval before any endpoint is registered.
