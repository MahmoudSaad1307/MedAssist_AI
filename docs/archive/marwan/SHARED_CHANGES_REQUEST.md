# Marwan — Shared Changes Requiring Owner Approval

> This file tracks shared changes that remain requests for their owners. The limited shared edits already applied on this branch are recorded with exact file/change/reason in `docs/marwan/SHARED_CHANGES_APPLIED.md` and require teammate sign-off. Requests below remain pending unless explicitly marked superseded.

## 1. `src/core/i18n/i18n.ts` — namespace registration (permitted Task 1 edit)

**Exact change made:** import the EN/AR JSON resources and register namespaces `medicalRecords`, `medicalRecordsDocs`, and `medicalRecordsLab` in the `resources` object and `ns` list. The `medicalRecords` content is owned by Task 1; the other two are empty EN/AR skeletons for Tasks 2 and 3.

**Reason:** namespaces must be registered once before feature screens can use `useTranslation('medicalRecordsDocs')` and `useTranslation('medicalRecordsLab')`; avoids repeated edits by each task.

## 2. `src/core/api/mock-runner.ts` — explicit mock-only runner helper

**Exact change requested:** add an exported `executeMockApiCall<T>(executeMock: () => Promise<T> | T): Promise<T>` that runs the same `simulateLatency()` and `checkForcedError()` behavior as `executeApiCall`, without requiring an endpoint ID or HTTP callback.

**Reason:** Marwan's endpoint IDs and paths are intentionally not approved. Current implementation calls `executeApiCall('', mock, unreachable)` so the default mode is mock and Dev Panel latency/forced errors still work. A dedicated helper removes the empty-string sentinel without inventing an endpoint ID or registering a path.

## 3. `src/core/api/endpoints.config.ts` — future endpoint registration

**Exact change requested:** after Mahmoud approves C1–C12 and assigns the real contract identifiers, register only those assigned IDs, paths, methods, owners and success statuses as mock by default. Do not use any IDs or paths from this proposal as if already approved.

**Reason:** live routing must be contract-owned and must not be guessed by the feature branch.

## 4. `src/dev/dev-store.ts` — future endpoint mode defaults

**Exact change requested:** add the same approved Marwan endpoint IDs to `defaultEndpointModes`, all defaulting to `mock`.

**Reason:** the Dev Panel must expose consistent mock/live overrides once endpoint IDs exist.

## 5. `src/dev/DevPanel.tsx` — future endpoint labels

**Exact change requested:** add user-facing labels for each approved Marwan endpoint ID to `ENDPOINT_LABELS` after assignment.

**Reason:** avoid raw endpoint IDs in the developer interface.

## 6. `src/core/api/mock-runner.ts` — proposed error mapping

**Exact change requested:** after contract approval, map any newly approved Marwan codes to their agreed HTTP status in `ERROR_CODE_TO_STATUS` (candidate codes are listed in `PROPOSED_CONTRACT.md`).

**Reason:** forced errors in the Dev Panel should match the approved contract.

## 7. `src/core/i18n/locales/{en,ar}/errors.json` and `src/core/api/error-messages.ts`

**Exact change requested:** add translated messages only for approved new error codes; correct the existing `UNSUPPORTED_FILE_TYPE` fallback so it reflects the common PDF/PNG/JPG allow-list (if Mahmoud confirms that allow-list). Keep all messages generic and free of health values.

**Reason:** the current fallback is knowledge-specific and mentions DOCX/TXT, which does not match the Marwan upload proposal.

## 8. `src/features/home/pages/HomePage.tsx` — `getFeatureMode` (partially superseded)

**Exact change requested:** no Marwan endpoint IDs exist yet. This branch now forces the Medical Records badge to remain `mock`; when approved IDs are assigned, map them explicitly to the feature. See `SHARED_CHANGES_APPLIED.md`.

**Reason:** the audit found the Medical Records live/mock badge currently reads another feature's endpoint state.

## 9. `src/app/layout/Sidebar.tsx`, `src/features/home/pages/HomePage.tsx`, and `src/core/i18n/locales/{en,ar}/common.json` (applied; sign-off pending)

**Exact change applied:** Sidebar and HomePage now resolve `feature.titleKey` / `feature.descriptionKey` from the registry. No locale aliases were added. See `SHARED_CHANGES_APPLIED.md`.

**Reason:** current raw-key behavior is in shared navigation/home rendering; Marwan feature pages cannot correct it locally without changing shared ownership.

## 10. `src/shared/ui/Dropzone.tsx`

**Exact change requested:** add configurable localized copy; validate extension and MIME consistently; reject zero-byte files; use a unique input ID; reset the input after selection; expose a single predictable tab stop; allow a caller-supplied heading level or remove the nested heading; retain logical CSS properties and accessible labels.

**Reason:** this shared component is used by Marwan and Nourhan. The audit identified heading-order, duplicate tab stop, input reset, MIME and empty-file gaps. Marwan's feature should not fork or modify it.

## 11. `src/app/router.tsx` (UX-only guard applied; sign-off pending)

**Exact change applied:** Medical Records routes are wrapped in the feature-owned UX guard and redirect non-doctor/admin roles to a localized home state. This does not enforce generic `FeatureRoute.roles` and is not a security boundary. Gateway authorization remains required. See `SHARED_CHANGES_APPLIED.md`.

**Reason:** feature role metadata currently does not provide a security boundary. The medical-records pages must not imply client-side gating is authorization.

## 12. `api-contract.md`

**Exact change requested:** after owner approval, add the C1–C12 capability definitions, request/response shapes, status/category allowed values, approved error codes, upload limits/transport, observation date semantics, review concurrency rules, explanation approval read/decision contract, and changelog entry. Assign exact endpoint IDs/paths/webhook names in the contract itself.

**Reason:** this file is the single source of truth. The current contract has no Marwan-owned document/lab endpoints, no upload-byte call, and no way to read lab explanation approval state.

## 13. `src/features/education/*` approval code

**Exact change requested:** Karim/Nourhan to decide whether a shared approval type/service can be extracted or whether lab explanations should call the shared approval API independently. Do not modify education code from Marwan's branch.

**Reason:** approval lifecycle and entity typing are currently education-centric and must not be silently coupled to lab explanations.

## 14. `src/core/config/env.ts`, `.env.example`, and `src/core/api/api-client.ts`

**Exact change requested:** decide and implement a server-side authentication boundary before any real patient data is introduced. Do not treat a `VITE_*` value as a secret: browser-bundled gateway keys must either be removed from the client and supplied by a trusted server/BFF, or explicitly documented as a low-privilege public key that cannot authorize access to patient records. Add real per-user session authentication/authorization at the gateway.

**Reason:** the audit found `VITE_API_KEY` is bundled into browser code and is described as the same key n8n webhooks check. It is not safe to rely on this for PHI access. This task remains synthetic/mock-only and does not read or use a gateway key.

## 15. `src/features/education/pages/ReviewQueuePage.tsx`, shared approval contract, and Karim's approval service

**Exact change requested:** derive reviewer identity from the authenticated server session. Do not trust `reviewer_id` sent by the browser as the authoritative reviewer. Update the approval contract and server-side audit record to retain the authenticated actor, decision, timestamp, and entity ID. Apply the same rule to lab extraction review when C7 is approved.

**Reason:** the audit found education currently hard-codes a reviewer ID based on the client-side role, and the temporary S4 contract accepts a body-supplied `reviewer_id`. A lab verification audit trail must not claim an identity supplied by an untrusted client. The Marwan mock's `doctor_demo_001` is synthetic demonstration data only.

## 16. `src/core/api/api-error.ts` and `src/core/api/error-messages.ts`

**Exact change requested:** use a safe, approved error code for network failures rather than labelling every network failure as `TIMEOUT`; do not render raw `Error.message` values for unknown errors. Map unknown/network failures to a localized generic message and keep technical details out of user-visible errors. If a distinct network code is needed, request it through contract Part 8 first.

**Reason:** the audit found `networkError()` currently returns code `TIMEOUT`, and `getErrorMessage()` returns raw messages for plain `Error` instances. A future adapter/library exception could contain sensitive values or implementation details. Marwan's own mock errors are deliberately generic, but the shared boundary should be hardened before live data is enabled.


## 17. `api-contract.md` — authenticated original-document access

**Exact change requested:** define an approved read-only capability for opening/downloading the original uploaded document. The response must specify an authenticated, short-lived access mechanism (for example, a signed URL or gateway-proxied stream), expiry behavior, authorization scope, and safe error codes. Assign an endpoint ID/path only in the shared contract after owner approval.

**Reason:** Task 2 exposes an `Open original` control, but C4 only lists original-file access as an unresolved question. The feature currently wires the control to a local mock-safe unavailable result and does not fabricate a URL, endpoint, or browser download.

## Task 3 — Lab review and explanation handoff

### 1. Original document page access
- **File:** `api-contract.md` (shared contract; owner: Mahmoud)
- **Exact change requested:** Define an authenticated original-document access operation that accepts `document_id` and `page_number`, and returns a short-lived, authorized page/document URL or a page-image payload. Define authorization, expiry, and supported PDF/image behavior. Do not add an endpoint ID/path until the contract owner assigns it.
- **Reason:** The review screen can show the immutable extracted excerpt and page, but the frozen feature contract has no safe way to retrieve the original PDF/image. The feature currently exposes a keyboard-operable mock-safe control that reports original-file access as unavailable; it does not invent a URL or bypass the gateway.

### 2. Persisted explanation edit decision
- **File:** `src/features/medical-records/models/medical-records.ts` and `src/features/medical-records/models/medical-records.schemas.ts` (Task 1 frozen interface; approval contract owner: Karim/Mahmoud)
- **Exact change requested:** Extend `ExplanationDecisionRequest` and its Zod schema with `decision: 'edit'` and an explicit `edited_text` (or agreed structured edited-fields) payload. Define whether `edit` also approves, matching the existing S4 contract semantics, and ensure the explanation read response returns the persisted edited text and review metadata.
- **Reason:** The frozen `useDecideExplanation` interface currently supports only `approve | reject`, and its request has no edited-text field. Task 3 therefore provides an edit surface but deliberately disables saving the edit until the shared contract/interface is approved; it will not pretend an approval request persisted text that it cannot carry.

### 3. Lab explanation approval entity and readback
- **File:** `api-contract.md` (shared contract; owner: Karim/Mahmoud)
- **Exact change requested:** Assign the approved `entity_type` for lab explanations, define the S4 lifecycle for approve/edit/reject, and confirm that `getExplanation` returns authoritative `review_status`, `reviewed_by`, and `reviewed_at` after each decision. Define server-side patient visibility enforcement for unapproved explanations.
- **Reason:** The existing shared approval contract does not define a lab-explanation entity or a generic approval-status read. No new entity type or endpoint is invented in this task.

### 4. Review audit event integration
- **File:** `api-contract.md` (shared contract; owner: Mahmoud/Karim)
- **Exact change requested:** Confirm the approved audit operation and event names for lab extraction verification, correction, flagging/resolution, explanation generation, and explanation approval/rejection. Define a minimal ID-only payload plus server-derived actor/time/model/prompt/workflow metadata; do not include values, units, ranges, excerpts, or patient health content.
- **Reason:** The current frozen feature API exposes no audit hook and the shared S5 audit endpoint is not registered. The mock review/explanation state is persisted for the session, but the feature must not invent an audit endpoint or send sensitive values to logs.

### 5. Review decision history / previous value
- **File:** `src/features/medical-records/models/medical-records.ts` and the shared lab-review response contract (Task 1 frozen model; contract owner: Mahmoud/Karim)
- **Exact change requested:** Add a server-owned append-only review-history representation containing the prior reviewed value/unit/range, new value/unit/range, decision, reason, reviewer identity, timestamp, and version. Keep the immutable `extracted` fields separate from this history.
- **Reason:** The frozen `LabExtraction.review` shape exposes only the current review state. It cannot show the prior verified value after a later correction/flag or provide a complete audit trail. The UI shows the server-returned current reviewer/timestamp and flag reason, while the original OCR extraction remains immutable; it does not fabricate a previous-value history.

### 6. Test-specific unit compatibility metadata
- **File:** `src/features/medical-records/models/medical-records.ts` and the lab-extraction response schema (Task 1 frozen model; contract owner: Mahmoud)
- **Exact change requested:** Return the canonical unit and an approved compatible-unit/conversion map per `canonical_test_key`, including precision/rounding rules. Define how reference-range bounds are normalized when a doctor changes units.
- **Reason:** The current frozen extraction contract contains only a free-text unit and no test-specific unit catalog. Task 3 applies conservative checks (non-negative finite values, non-empty units, and a 0–100 ceiling for percent units) and refuses to invent clinical thresholds or conversions. Full unit compatibility validation needs server-owned metadata.
