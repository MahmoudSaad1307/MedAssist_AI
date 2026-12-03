# Mazen's Contribution — Appointments, Reminders & Follow-ups

> **Owner:** Mazen
> **Endpoints:** M1–M13 in [`api-contract.md`](api-contract.md): appointments (M1–M6), reminders (M7–M10), follow-ups (M11–M13)
> **Demo scenario 3:** appointment → reminder → post-visit follow-up and escalation to the doctor
> **Code:** the Python service in [`mazen/`](mazen/) and the website's `src/features/appointments`, `src/features/reminders` and `src/features/followups`

---

## 1. What it does

1. **Booking.** The patient writes or says when they want to come ("next week in the morning", "بكرة الساعة 10"). The AI reads it into dates, a part of the day and a doctor or specialty (M1). Step 1 asks one short question at a time when the day, the time or the doctor is missing. Step 2 offers the best free times, and the patient books in one tap (M2, M3). The AI never books by itself.
2. **My appointments.** Upcoming, past and cancelled visits (M4), with cancel (M5) and reschedule (M6). Rescheduling uses the same chat as booking, offers only later times with the same doctor, and never overlaps the patient's other visits.
3. **Reminders.** A reminder 24 hours before each visit, and medicine reminders at the patient's chosen times, sent on the minute. Each comes as a text card, a large visual card or audio with a written transcript (M7–M10). The lock screen only ever shows a generic line, never a medicine or a diagnosis.
4. **Follow-up check-in.** When a visit ends, the patient gets a two-question check-in: how they feel compared with the last visit, and anything else for the doctor, typed or spoken (M11, M12). Its reminder opens it directly, and the Follow-ups page lists the open ones.
5. **Doctor's triage.** Answers that say "worse" or "the same", or mention a warning sign such as chest pain, are flagged and listed first for the doctor, each with an AI summary of the answers that stays a draft until the doctor approves it (M13, S4).

Everything works in Arabic and English, right to left and left to right, in light and dark mode.

## 2. Architecture

| Team plan workflow | Python module | Endpoints | Background jobs |
|---|---|---|---|
| appointment-automation | `mazen/app/appointment_automation.py` | M1–M6 | — |
| reminder-format-router | `mazen/app/reminder_format_router.py` | M7, M8 | builds every reminder in the patient's format; retries missing audio every minute |
| medication-reminders | `mazen/app/medication_reminders.py` | M9, M10 | every minute, on the minute: makes the medicine reminders that are due and sends every due reminder |
| follow-up-automation | `mazen/app/follow_up_automation.py` | M11–M13 | every 5 minutes: ends finished visits and sends their check-ins, expires old ones, sends one more reminder for a check-in unanswered after 3 days, retries missing AI summaries |

- **Python instead of n8n** (agreed by the team on 9 November 2026). A FastAPI service serves the contract's 13 webhooks with exactly the contract's names and shapes, so the gateway and the website see no difference.
- **Shared services through the gateway only.** AI goes through `/api/llm` (S2), audio through `/api/tts` (S1), the doctor's approval through `/api/approvals` (S4), and important actions are recorded with `/api/audit` (S5). The service never talks to an AI provider directly.
- **AI in two places:** reading booking requests (M1, prompt `intent_v6`) and summarising check-in answers (M12, prompt `followup_v2`). Every AI answer is checked against a schema, retried once, then replaced by a safe fallback.
- **Local stand-in gateway** (`mazen/gateway_stub/`): for development and demos it serves the website at the contract's addresses and forwards to the service. It can use a real model (any OpenAI-compatible provider, such as Groq) or a simple fake AI.
- **Database:** PostgreSQL tables in `mazen/sql/01_schema.sql`, with synthetic demo data only.

## 3. Website pages

| Page | Address | What it offers | Endpoints |
|---|---|---|---|
| Book Appointment | `/appointments/book` | request by text or voice, a short chat for missing details, best free times, all free times, booking with an optional reason | M1, M2, M3 |
| My Appointments | `/appointments` | tabs, cancel, reschedule through the booking chat, the 24-hour reminder line | M4, M5, M6 |
| Reminders Center | `/reminders` | the settings in use; Active, Upcoming and History tabs; Taken, Snooze, Confirm, Dismiss and Answer the check-in; lock-screen preview; a one-tap switch to the website's language; refreshes every 30 seconds | M7, M8, M9, M10 |
| Reminder Preferences | `/reminders/preferences` | format with a live preview and 1–6 times; reminders follow the website's language | M7, M8 |
| Follow-ups (patient) | `/followups` | the check-ins waiting for an answer; two questions, typed or spoken with the browser's speech recognition, checked before sending | M9, M11, M12 |
| Follow-up Triage (doctor) | `/followups/doctor` | Answered, Waiting and Expired tabs; flagged first with the reason; trend; AI summary to approve; search; cards or table | M13, S4 |

## 4. Safety and privacy rules

- **The AI never books.** It only reads the request; the patient picks and confirms every booking.
- **The AI never sees who the patient is.** Prompts contain no patient ids or names.
- **Flags don't depend on the AI.** A fixed rule flags "worse", "the same" and warning-sign words in English and Arabic, even when the AI is down. The AI may add a flag, never remove one.
- **AI output is a draft.** Summaries say "AI draft, needs your review" until a doctor approves them. Patients never see flags or summaries.
- **Lock-screen text is always generic.** Medicines and visit details appear only inside the app.
- **Private text stays private.** The reason for a visit is stored but never logged. Logs carry ids only, never health details.
- **Synthetic data only.** Keys live in a git-ignored `.env`.

## 5. Deliverables in the repository

| Path | Description |
|---|---|
| `mazen/app/` | The FastAPI service: the four modules above, contract error shapes, the gateway client, time handling (+02:00), demo slots for the next 21 days, the job scheduler |
| `mazen/gateway_stub/` | Local stand-in for the team gateway (development and demos only) |
| `mazen/sql/` | The starting tables, synthetic seed data, and numbered table changes (`migrations/`) that the service applies when it starts |
| `mazen/tests/` | 247 pytest tests |
| `mazen/evals/` | AI evaluation: labelled booking requests and check-in answers, with `results.md` |
| `mazen/postman/` | Collection for the team's shared Postman workspace |
| `mazen/scripts/end_visit.py` | Demo helper: ends one visit now, so its check-in and reminder appear within a minute |
| `mazen/docs/endpoints.md` | Handover notes for every endpoint, with real sample requests and responses |
| `mazen/docs/manual-test-plan.pdf` | 112 hand tests for the website, in English and Arabic |
| `mazen/docs/reminders-issues-for-mahmoud.pdf` | Items for Mahmoud, and the changes made in his shared files, for his review |
| `mazen/README.md` | How to run, test and connect the service, the AI settings, known limits and the open questions for the team |
| `src/features/appointments/`, `reminders/`, `followups/` | The website pages above, with their API clients, models, mock data and tests |

## 6. Tests and verification

```bash
# The service (needs Docker for PostgreSQL; the tests build their own database and always use the fake AI)
cd mazen
docker compose up -d postgres
uv run pytest            # 247 tests
uvx ruff check .

# The website
npm test                 # 198 tests; 159 of them (21 files) cover these pages and the shared parts changed for them
npx tsc --noEmit -p .
npm run lint
npx playwright test      # 8 browser tests: smoke flows and accessibility scans

# The team gateway (27 tests; 12 of them for M1–M13 through this service, who may ask for what, and the approval sync)
cd gateway
python -m pytest tests
```

- **Service tests** cover every endpoint's fields and error codes, the contract's error cases (empty body, missing key, wrong value, unknown id, duplicate, AI down), and the safety rules above.
- **AI evaluation** against a real model (`openai/gpt-oss-120b` on Groq), run on 2 December 2026: booking requests 30/30 right; exact times, doctors and specialties 19/19; check-in trends 18/18 with safe summaries 18/18; warning signs 15/15. That run came before "next week" became Saturday to Friday. The cases are updated, so rerun with `uv run python -m evals.run_evals` (see `mazen/README.md`).
- **In a real browser:** every page was checked with M1–M13 and S4 set to `real`, in both languages.
- **Mahmoud's review items, on the team's stack (4 December 2026):** 31 checks through the team gateway passed. A new website sign-up booked straight away, and a doctor added to the team's table had slots at once. Every M1–M13 call with another user's id got 403, and the admin's and the team services' calls still worked. Reject then approve left M13 and the gateway's table in agreement. The service refused Neon's pooled address at start-up.
- **With the team's stack:** the team's database, the team gateway and this service, started from `docker-compose.yml`. Booking, the appointment list, reminders, preferences, a check-in, the doctor's list and the approval sync all worked through the team gateway, from curl and from the website. The service's tables stayed in the `mazen` schema, and the team's tables were untouched.

## 7. Changes in teammates' files

With Mahmoud's go-ahead (30 November 2026), small fixes went into shared files when Mazen's pages needed them. Each is listed for his review in section 6 of `mazen/docs/reminders-issues-for-mahmoud.pdf`:

- `src/shared/ui/`: dialogs centred on the Arabic site; Arabic texts and text direction in `PhoneFrame`, `TranscriptView` and `AudioPlayer`; the booking steps bar's lines no longer run under the step names (`Stepper`); the empty-list text from the translation files (`QueryBoundary`).
- `src/core/auth/` and the login page: after Sign Out, the next person to sign in lands on their own dashboard instead of the page the previous user had open.
- `src/features/_registry/feature-registry.ts`: the patient's appointment list is for patients and admins only.
- `src/dev/`: a "Set All To Real" button in the Dev Panel.
- `api-contract.md`: version 0.3 adds `source_id` to M9 reminders, agreed with Mahmoud on 3 December 2026, so a check-in reminder can open its check-in.

For merging into `main`, with the team's confirmation:

- `gateway/`: M1–M13 go to this service when `MAZEN_SERVICE_URL` is set (n8n otherwise, as before), in a new `clients/mazen_client.py`. `/api/approvals` passes a `followup_summary` decision to the service, so M13 shows "approved". New tests in `tests/test_mazen_service.py`.

After the merge, four items from Mahmoud's review (`MAZEN_INTEGRATION_REVIEW.md`) were fixed:

1. **Who may ask for what** (`gateway/core/ownership.py`, used by every M1–M13 route in `gateway/main.py`): a signed-in patient may only send their own `patient_id`, a doctor may only open M13 with their own `doctor_id`, and anything else gets 403 `FORBIDDEN`. The admin, and the team's own services calling with the gateway key, may use any id.
2. **Real patients and doctors:** with `TEAM_SCHEMA=public`, the service reads the team's `patients` and `doctors` tables. A patient who signed up on the website can book straight away, and so can a doctor the admin adds. A doctor who stops taking bookings loses their free slots within 10 minutes.
3. **Neon:** the service refuses to start on Neon's pooled address, which can't keep its schema setting, and says to use the direct one. It also checks at start-up that its connections really work in its own schema.
4. **Rejecting a summary:** a rejection no longer locks the summary (M13 has no "rejected", so it stays a draft the doctor can still approve). The gateway now records the decision first and removes the record if the service refuses or can't be reached, so the two can't disagree.
- `docker-compose.yml`: the service runs in the team's stack, with its tables in its own `mazen` schema of the team database.
- `eslint.config.js`: `npm run lint` skips `beshoy/lib/transcribe.code.js`, which is n8n Code node source and can't be parsed as JavaScript. Lint failed on `main` because of it.
- The browser tests failed on `main` too:
  - `e2e/a11y.spec.ts` now waits for pages to finish fading in before scanning, since half-faded text measured as too faint.
  - Three texts were really too faint and are now darker: the footer's copyright line, the login page's register link, and the doctors directory's fee label.
  - The login layout's slogan is no longer a second main heading.

## 8. Integration status and open items

The whole scenario runs end to end, both through the stand-in gateway and through the team gateway in the team's Docker stack. Still to do with the team:

- **Mahmoud:**
  - Deploy the service in the cloud (a Render web service from `mazen/Dockerfile`, on Neon's direct connection string, without `-pooler`, with `DATABASE_SCHEMA=mazen` and `TEAM_SCHEMA=public`). Then set `MAZEN_SERVICE_URL` and `MAZEN_SERVICE_KEY` on the gateway. M1–M13 are already `real` on `main` (commit `67311bd`), so until the service is deployed the live site's appointment, reminder and check-in pages show errors. The steps are under "With the team's gateway" in `mazen/README.md`.
  - Check the wording of contract 0.3.
  - Show the patient's visit reason in the Daily Briefing (`agenda_items[].reason`, from `appointments.reason_text`).
  - Decide whether a new preference should change reminders not sent yet.
- **Karim:**
  - Connect the real approval gate to M13's approval status (today through the service's `/followups-approval`).
  - Agree the doctor alert for flagged check-ins.
  - Review the warning-sign word list.
- **Contract:** M13 gives the doctor the AI summary but not the patient's own answers or the visit date.
- **Beshoy:** voice answers use the browser's speech recognition for now. Once speech to text (S6) can receive an uploaded recording, it could replace it.
- **Not done yet:** testing together with the other modules. Mahmoud reviewed the branch in `MAZEN_INTEGRATION_REVIEW.md`; the items on this side are fixed (section 7), and the rest are his (cloud AI model, saving the audio files, deployment).

The full list, with what the code does meanwhile, is under "Open questions for the team" in `mazen/README.md`.

## 9. Run it

```bash
cd mazen
cp .env.example .env     # set POSTGRES_PASSWORD and MEDASSIST_KEY; optionally a model under "The AI"
docker compose up --build
```

This starts PostgreSQL, the service on port 8100 and the stand-in gateway on port 8200. With the team's stack instead, run `docker compose up -d --build postgres gateway mazen-service` from the repository root. For the website, follow "Connect the web page" in `mazen/README.md`, open http://localhost:3000, and set M1–M13 and S4 to `real` in the Dev Panel. To try the follow-up part without waiting for a visit to end, run `uv run python -m scripts.end_visit apt_XXXX` with a booked appointment's id.
