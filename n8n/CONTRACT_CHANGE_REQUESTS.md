# Contract change requests — NOT APPROVED

| Area | Requested change | Reason / owner |
|---|---|---|
| Document processing C1/C2 | Define `original_filename` vs `file_name`, `uploaded_by`, file URL semantics, user-selected category preservation, async processing state/readback, and `page_count` response. | Mahmoud + Person 1; current proposal and existing N2 differ. |
| Documents C3–C5 | Confirm list pagination/filter response, original-file access reference, retry conflict code/status, and whether `user_selected_category` is a wire field. | Mahmoud. |
| Lab analysis | Approve a start-analysis request/response and report_date field; define how invalid-but-retained model candidates are represented. | Mahmoud. |
| Lab review C7 | Add `reviewer_id` only as a server-derived identity; define `reason` vs `flag_reason`, append-only decision history, and stale-version conflict code (candidate `VERSION_CONFLICT`). | Mahmoud + Karim. |
| Trend/explainer | Define trend response shape including points, range bounds, per-point status, accessible text alternative; add explicit mixed-unit error code if desired. | Mahmoud + Nourhan. |
| RAG | Confirm invocation of N1 `knowledge-search` and pass-through source schema; define `NO_SOURCES_FOUND` status 422 for this feature. | Nourhan + Mahmoud. |
| Explanation approval | Add approval `entity_type` for lab explanations (provisional suggestion: `lab_explanation`) and an explanation readback operation returning `review_status`, `reviewed_by`, `reviewed_at`. | Karim + Mahmoud. |
| Patient visibility | Define forbidden-style response code for unapproved explanation reads and enforce visibility server-side. | Karim + Mahmoud. |
| Errors | Candidate codes `VERSION_CONFLICT`, `RESULT_NOT_VALIDATED`, `PROCESSING_FAILED`, `UPLOAD_TOO_LARGE`; workflows must continue using existing codes until approved. | Mahmoud. |
