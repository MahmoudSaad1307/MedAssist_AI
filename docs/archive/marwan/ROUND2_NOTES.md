# Round 2 fixes (apply AFTER playwright_fixes_overlay.zip)

Extract over the repo root, then: npx tsc -b && npx eslint . && npx vitest run && npx playwright test

Shared files touched (need Mahmoud's OK):
- src/styles/tokens.css      --text-muted: light neutral-400 -> oklch(0.50 0.010 260) (5.7:1), dark neutral-500 -> neutral-400 (7.2:1)
- src/app/layout/Sidebar.tsx locked items: removed opacity-60; MOCK badge amber-800 (light) / amber-300 (dark)
- src/shared/ui/Button.tsx   primary: teal-600 -> teal-700 (white text 5.4:1; teal-600 was 3.66:1)
- src/dev/DevPanel.tsx       dark toggle teal-600 -> teal-700
- src/shared/ui/Skeleton.tsx role="status" on the aria-labelled div (axe: aria-prohibited-attr)
- src/features/home/pages/HomePage.tsx card titles back to features.<camelCaseId>.title (fixes smoke test; "Appointments Management")
Marwan files: medical-records-pages.test.tsx (3 wrong findByText('5') assertions)
