# Shared changes applied — Marwan Files & Lab Results

Shared edits on this branch cover navigation/home, the route wrapper, bilingual common copy, chart theme tokens, test setup, the E2E accessibility matrix, root scripts and ignore rules. No endpoint registrations were added. Teammate sign-off is required before merging.

## 1. Registry translation keys

- **File:** `src/app/layout/Sidebar.tsx`
- **Exact change:** use `feature.titleKey` instead of constructing `nav.${feature.id}` for both permitted and restricted navigation entries.
- **Reason:** the `medical-records` feature ID is kebab-case while its existing translation key is `nav.medicalRecords`; constructing a key from the ID exposed raw i18n keys. The registry already carries the canonical translation key.

- **File:** `src/features/home/pages/HomePage.tsx`
- **Exact change:** use `feature.titleKey` and `feature.descriptionKey` instead of constructing `features.${feature.id}.*`; force the Medical Records mode badge to remain `mock` until a contract-approved endpoint ID exists.
- **Reason:** the registry keys are authoritative, and Marwan has no registered endpoint IDs by design. The badge must not reflect Mazen's `M*` endpoint modes.

## 2. Medical Records UX role guard

- **File:** `src/app/router.tsx`
- **Exact change:** wrap only `medical-records` route elements in the feature-owned `MedicalRecordsRoleGuard`; the guard redirects non-doctor/admin roles to the home route with a local access-denied state.
- **Reason:** prevent accidental navigation into doctor/admin screens through a direct URL. This is a UX control only; the gateway must enforce authorization independently.

- **File:** `src/features/home/pages/HomePage.tsx`
- **Exact change:** show the translated access-denied state when redirected from Medical Records.
- **Reason:** make the redirect understandable in the selected language.

- **Files:** `src/core/i18n/locales/en/common.json`, `src/core/i18n/locales/ar/common.json`
- **Exact change:** add `messages.medicalRecordsAccessDenied` in English and Arabic.
- **Reason:** bilingual route-guard feedback.

- **File:** `src/core/config/env.ts`
- **Exact change:** document next to `VITE_API_KEY` that Vite-exposed values are public in the browser bundle and are not an authorization boundary.
- **Reason:** avoid treating the public client key as a secret or server-side role check. No key value or gateway behavior was changed.

## 3. Shared chart theme tokens

- **File:** `src/styles/tokens.css`
- **Exact change:** define `--chart-series-1`, `--chart-alert`, `--chart-range`, and `--chart-marker` for both light and dark themes.
- **Reason:** remove hard-coded chart fallbacks and provide chart colors with computed contrast above 3:1 against the corresponding card surface. See `FINAL_REPORT.md` for computed ratios; real browser/axe contrast remains unverified.

## 4. Shared test console-error guard

- **File:** `src/test/setup.ts`
- **Exact change:** capture `console.error` during each test and fail the test if any call occurs; retain automatic Testing Library cleanup.
- **Reason:** make React warnings, including `act()` warnings, visible as test failures rather than allowing noisy passing suites. Feature page tests explicitly clean up before resetting i18n.

## 5. Shared accessibility route matrix

- **File:** `e2e/a11y.spec.ts`
- **Exact change:** add axe scans for the four Medical Records routes across EN/AR and light/dark, using WCAG 2.0 A/AA, WCAG 2.1 AA and WCAG 2.2 AA tags with color-contrast enabled.
- **Reason:** provide automated route coverage for the feature's bilingual themes. These scans were added but could not be executed in this environment because Vite could not load the missing Linux Rollup binary and Chromium could not be downloaded.

## 6. Root scripts and generated-artifact ignore

- **File:** `package.json`
- **Exact change:** add `generate:synthetic-reports` and `report:accuracy` scripts using Node 22's built-in TypeScript stripping.
- **Reason:** make the assignment's synthetic fixtures and field-level accuracy report reproducible without adding a dependency or changing the pinned TypeScript version.

- **File:** `.gitignore`
- **Exact change:** ignore `vitest-error.log`.
- **Reason:** keep generated test failure logs out of commits and the deliverable archive.
