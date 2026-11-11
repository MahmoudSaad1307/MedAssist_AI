# Marwan's Contribution — Files & Lab Results

This package contains the repository files for Marwan's assigned **Files & Lab Results** frontend contribution.

## Included features

1. **Medical Documents** — a doctor/admin page to view and organize document records by Laboratory, Imaging, Medication, and Clinical history. It includes a demo upload interaction and document status/category labels.
2. **Lab Extraction Review** — a review page that places the original report excerpt beside extracted test name, value, unit, and reference range so a doctor can verify or flag the extraction.
3. **Visual Lab Explainer** — reference-range visualizations, historical trends, source context, and text/table alternatives.

## Repository files in this package

```text
src/
├── core/i18n/locales/
│   ├── en/common.json                         (updated)
│   └── ar/common.json                         (updated)
└── features/
    ├── _registry/feature-registry.ts           (updated)
    └── medical-records/
        ├── INTEGRATION.md
        ├── models/medical-records.ts
        ├── mocks/medical-records.data.ts
        ├── components/
        │   ├── DocumentCategoryBadge.tsx
        │   ├── DocumentStatusBadge.tsx
        │   ├── LabTrendChart.tsx
        │   └── ReferenceRangeBar.tsx
        └── pages/
            ├── MedicalDocumentsPage.tsx
            ├── LabReportReviewPage.tsx
            └── LabReportExplainerPage.tsx
```

## Important implementation boundary

The supplied repository is a React/TypeScript frontend. This contribution currently uses **synthetic demo data**. The upload interaction stores file metadata in page state; it does not upload file bytes or run real processing.

The following backend pieces are **not included or connected** in this package:

- PDF text extraction or Tesseract OCR.
- Ollama classification or lab-value extraction.
- PostgreSQL persistence.
- n8n workflows (`document-processing`, `lab-report-analyzer`, `lab-explainer`).
- A confirmed API contract for Marwan's endpoints.

Do not treat demo values as real patient data. Agree endpoint IDs and request/response schemas with the team before adding API calls. Extracted lab values must be checked against the original source by a doctor before they are used downstream. Patient-facing AI explanations still require the team's shared doctor-approval gate.

## How to apply this package

1. Open the existing repository folder in PowerShell.
2. Create a new branch before extracting these files:

   ```powershell
   git switch -c marwan-files-lab
   ```

3. Extract the **contents** of this ZIP directly into the repository root (the folder containing `package.json`). Allow the `src` folders to merge.
4. Review the changes:

   ```powershell
   git status
   git diff --stat
   ```

5. Install dependencies and run the checks:

   ```powershell
   npm ci
   npm run build
   npm run lint
   ```

6. Commit and publish the branch:

   ```powershell
   git add MARWAN_CONTRIBUTION.md src/features/medical-records src/features/_registry/feature-registry.ts src/core/i18n/locales/en/common.json src/core/i18n/locales/ar/common.json
   git commit -m "Add Marwan medical records and lab results UI"
   git push -u origin marwan-files-lab
   ```

The `git push` command creates the branch on GitHub if it does not already exist there.

## Validation note

A dependency installation/build check could not be completed in the packaging environment because `npm ci` timed out. Please run the checks above locally before asking teammates to merge this contribution.
