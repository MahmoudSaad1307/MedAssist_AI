# PROPOSED: doctor correction of a document's category (not approved, no endpoint id assigned)

Status: PROPOSAL for Mahmoud and Karim. Nothing here is built or registered. The endpoint id is for Mahmoud to
assign (contract Part 8). Until it is approved the UI only DISPLAYS the automatic suggestion (Stage B4 done).

## Why it is needed

The automatic classifier only suggests a category (`suggested_category`, `suggestion_source`,
`suggestion_confidence` on the document). The category chosen at upload is never overwritten. When the two differ,
a doctor needs a way to say which one is right.

## Proposed call

    PATCH /api/documents/{document_id}/category          (verb and path are a suggestion; id TBD)

Request (one JSON object, snake_case):

    { "category": "laboratory | imaging | medication | clinical-history" }

Response: the document, same shape as the single-document read (F3), with the new `category`.

Who may call it: doctors only. Patients get 403. Admins are read-only (team decision 2), so 403 as well.
The doctor must be allowed to see that patient's document, exactly like the other document routes.

Errors (existing codes where possible):

| Status | Code | When |
|---|---|---|
| 400 | INVALID_INPUT | the category is not one of the four |
| 401/403 | UNAUTHORIZED / FORBIDDEN | not signed in / not a doctor |
| 404 | DOCUMENT_NOT_FOUND | unknown document, or one the doctor may not see |
| 409 | CATEGORY_LOCKED (new code, needs approval) | at least one lab result of the document already has a review decision |

No health information in any error text.

## Behaviour to agree

1. Audit: every correction writes an audit record (actor, time, workflow id `document-category`, document id).
   No report text. Who writes it: the gateway route itself, like the other document actions.
2. Lock after review: once any lab value of the document has been verified, corrected or flagged, the category
   cannot change (409), so verified values never end up under a non-lab document.
3. Correcting TO laboratory a document that has no extracted values: should it start extraction? Proposed: yes,
   by re-queueing the same processing as the retry route, only when the document is `needs-review`, has no
   extractions and no review decisions. Open question: Mahmoud's worker or inline mode.
4. Storage: the corrected category simply replaces `category`. Open question: do we also want a column
   `category_source` (user | doctor) and a timestamp? Proposed: no, the audit record is enough for now.
5. The suggestion fields stay as they are (they describe what the system thought, not the final answer).

## Frontend after approval

A "Change category" control on the document detail page for doctors only: a select with the four categories and a
confirm button, a live-region message after saving, focus back to the heading, English and Arabic, keyboard
only, mock mode first, real mode only after the endpoint is registered. Built in a later step.
