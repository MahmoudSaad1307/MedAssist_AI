# Manual accessibility checks: lab records (Marwan)

Automated tests (Vitest, axe in jsdom, Playwright + axe) cover structure, names and labels, but not real contrast over
real backgrounds, real screen readers, zoom, or how Arabic looks. Tick each box only after doing it yourself, and
note the date, the browser and the tool. Use synthetic data only.

Run the automated checks first:

```powershell
npx vitest run
npx playwright test e2e/medical-records-documents.spec.ts e2e/medical-records-lab.spec.ts e2e/medical-records-stage-h.spec.ts e2e/a11y.spec.ts
```

(Stop any running `npm run dev` before Playwright; see the comment in `playwright.config.ts`.)

## Pages to cover

Doctor: `/medical-records`, a document detail page, `/medical-records/lab-review`, `/medical-records/lab-explainer`.
Patient: `/my-labs`.

## Keyboard only (no mouse), English and Arabic

- [ ] Upload a document, then open it from the list.
- [ ] Review: verify a confident result; correct a value; flag a result with a reason; resolve the flag.
- [ ] Uncertain result: the acknowledgement checkbox blocks verifying until ticked.
- [ ] Image report: "Show original image" opens and closes with Enter and Space; the scrollable image can be scrolled with arrow keys.
- [ ] Explainer: generate a draft, open "Edit draft", change the text, "Save and approve". Focus is never lost or trapped.
- [ ] "Approve" is disabled while an edit is unsaved.
- [ ] `/my-labs`: switch Visual / Data table; every control has a visible focus ring.

## Screen reader (NVDA on Windows; VoiceOver on macOS or iOS if available)

- [ ] Review cards: test name, value, unit, range, confidence and status are read in a sensible order.
- [ ] Saving, verified, flagged, conflict and error messages are announced once, not repeatedly.
- [ ] Range bar and trend chart: the text alternative and the data table are reachable and make sense.
- [ ] Original image: the alt text is read, and the quoted excerpt gives the text.
- [ ] Explanation: sources, "waiting for doctor approval" and "approved by a doctor" are read.
- [ ] Arabic pages are read in Arabic. Numbers and units do not come out jumbled.

## Visual

- [ ] 200% zoom and a 320 px wide window: no sideways scrolling of the page. Tables and charts scroll inside their own region.
- [ ] Light and dark themes: text, chart lines, range markers, badges and focus rings are readable.
- [ ] Meaning is never carried by colour alone. Out-of-range, flagged, uncertain and verified each show a label or icon too.
- [ ] Arabic (RTL): range bar low/high side, chart dates, tables, mixed Arabic and Latin numbers and units, source excerpts, the edit box.

## Not covered anywhere yet

- Patient audio of an approved explanation: blocked until the gateway can generate it for a patient (the TTS route is doctor/admin only).
- Real scanned images: needs Tesseract installed, then a run on genuine camera or scanner files.

Results:

| Date | Tester | Browser / tool | Checks done | Problems found |
|------|--------|----------------|-------------|----------------|
|      |        |                |             |                |
