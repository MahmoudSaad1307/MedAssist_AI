# Verification status — Marwan: Files & Lab Results

Last verified: 2026-11-21 (Vitest and Playwright results come from the owner's Windows machine, Node 22;
tsc and eslint were also re-run in a Linux sandbox).

| Check | Result |
|---|---|
| `npx tsc -b` (TypeScript 5.7.3) | pass |
| `npx eslint .` | pass |
| `npx vitest run` | **22 files, 111 tests passed** |
| `npx playwright test` (chromium) | **31 passed** — axe (WCAG 2.0–2.2 A/AA, colour contrast on) for the 4 medical-records routes in EN/AR x light/dark; upload + retry; lab review, cited draft and approval (EN/AR); keyboard-only review; role-guard redirect; original smoke/a11y specs |
| `npx vite build` | **not re-run after the final fixes — run it once and confirm** |

## Still manual
See `TASK3_MANUAL_CHECKS.md`: real screen readers (NVDA/VoiceOver), 200 % zoom/reflow, visual RTL review, mobile viewport.

## Mock-only (nothing is live)
Every Marwan capability runs on the stateful mock through `executeApiCall`. No endpoint is registered in
`src/core/api/endpoints.config.ts`. Blocked on: upload transport (Mahmoud), approval entity type + status read (Karim),
test/unit canonicalisation, original-file access, audit (S5), real authentication/authorisation, `VITE_API_KEY` exposure.

## Shared files changed (need teammates' sign-off)
src/styles/index.css (`@custom-variant dark`), src/styles/tokens.css (`--text-muted`), src/app/layout/Sidebar.tsx,
src/shared/ui/Button.tsx, src/shared/ui/Skeleton.tsx, src/dev/DevPanel.tsx, src/features/home/pages/HomePage.tsx,
src/app/router.tsx (role guard), playwright.config.ts, e2e/a11y.spec.ts, src/core/i18n/*, package.json.
See `SHARED_CHANGES_APPLIED.md` and `FINAL_REPORT.md` (FINAL_REPORT predates the later test runs; this file is current).
Note: 30+ other places in the app still use white text on teal-600 (3.66:1); only Button and the Dev Panel were changed.
