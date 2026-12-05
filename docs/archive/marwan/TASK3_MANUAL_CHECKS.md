# Task 3 — Manual verification checklist

Automated tests cover structural semantics and mock workflows. The following checks require a real browser/assistive technology and have not been performed in this environment:

- [ ] Contrast in light and dark themes, including chart series, range markers, status text, and focus indicators.
- [ ] NVDA on Windows and VoiceOver on macOS/iOS for review cards, source controls, async announcements, trend charts, data tables, citations, and approval actions.
- [ ] 200% zoom/reflow without horizontal page scrolling; verify table/chart regions remain keyboard-scrollable.
- [ ] Real RTL visual review in Arabic, especially logical range-bar marker/bounds, chart dates, mixed numeric/text direction, and source excerpts.
- [ ] Keyboard-only end-to-end review using Tab/Shift+Tab/Enter/Space, including acknowledgement checkbox, correction confirmation, flag resolution, conflict reload, and approval.
- [ ] Original PDF/image opening after Mahmoud defines authenticated page access.

The original-document action is intentionally mock-safe and does not fabricate a URL. Explanation edit persistence is blocked pending the frozen API/contract extension recorded in `SHARED_CHANGES_REQUEST.md`.
