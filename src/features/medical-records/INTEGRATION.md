# Marwan — Files & Lab Results

This folder adds the frontend screens for Marwan's assigned work:

1. Medical document organization: Laboratory, Imaging, Medication, and Clinical history.
2. Lab extraction review: the original source excerpt is shown beside each extracted value so a doctor can verify or flag OCR results.
3. Visual lab explainer: range comparisons, historical trends, text alternatives, and source excerpts.

## Current implementation boundary

The repository ZIP supplied for this work is a React/TypeScript frontend. It does not include a Python backend or exported n8n workflows. The current `api-contract.md` also does not define Marwan-owned document/lab endpoints. Therefore these screens use synthetic local demo data only. The upload page currently stores file metadata in React state; it does not upload file bytes, run OCR, call Ollama, or write to PostgreSQL.

Do not add guessed endpoint IDs to `src/core/api/endpoints.config.ts`. Before connecting the frontend, agree with the team on the request/response shapes, endpoint IDs, file-upload transport, document IDs, and observation schema, then update `api-contract.md` and the endpoint registry together.

## Backend workflows to implement outside this frontend

- `document-processing`: accept an uploaded PDF/image; classify it as Laboratory, Imaging, Medication, or Clinical history; extract selectable PDF text or run OCR; structure the result; persist the document metadata and extracted content.
- `lab-report-analyzer`: extract test name, value, unit, reference range, source page and source excerpt. Preserve the original text and surface uncertain/invalid numbers for doctor review; never silently guess a value.
- `lab-explainer`: consume doctor-validated observations; prepare reference-range chart data, trends and plain-language draft text; attach source references from the team's medical knowledge retrieval service.

## Required safeguards

- Use synthetic test reports during development.
- Keep original source files/excerpts linked to extracted values.
- A doctor must verify extracted lab values before they are used in explanations.
- Extraction verification is not the same as approval of patient-facing AI content. Use Karim's shared approval gate for that.
- Avoid including patient health details in n8n execution logs. Audit AI calls with the agreed workflow ID and prompt version.
- Give every chart a text/table alternative and never communicate status through color alone.

## Files in this feature

- `models/medical-records.ts`: frontend types and range helpers.
- `mocks/medical-records.data.ts`: synthetic documents, extracted lab values and trend data.
- `components/`: category/status badges and accessible chart visualizations.
- `pages/MedicalDocumentsPage.tsx`: upload/classification UI and document list.
- `pages/LabReportReviewPage.tsx`: side-by-side source/extraction validation UI.
- `pages/LabReportExplainerPage.tsx`: validated-result range bars, historical trend, and text alternative.
