# MedAssist AI · Mazen's part: appointments, reminders and follow-ups

A Python service that does the job of Mazen's four n8n workflows (the team agreed on 2026-11-09 to build it in
Python instead of n8n). It serves the 13 endpoints M1–M13 with exactly the shapes in
[`../api-contract.md`](../api-contract.md) Part 3, so the web page and the gateway don't see any difference.

| Workflow (team plan) | File | Endpoints | Background jobs |
|---|---|---|---|
| appointment-automation | `app/appointment_automation.py` | M1–M6 | — |
| reminder-format-router | `app/reminder_format_router.py` | M7, M8 | builds every reminder in the patient's format; retries missing audio |
| medication-reminders | `app/medication_reminders.py` | M9, M10 | medication reminders at the patient's times; sends due reminders |
| follow-up-automation | `app/follow_up_automation.py` | M11–M13 | creates a check-in when a visit ends; one more reminder if it is unanswered after 3 days; retries AI summaries |

Everything else:

```
app/            the service: main.py (app + key check), errors.py (contract error shape), gateway.py (the only
                code that calls the gateway), db.py, timeutil.py (+02:00), seed.py (demo slots), jobs.py
gateway_stub/   a local stand-in for Mahmoud's gateway, for development and demos only
sql/            01_schema.sql (the starting tables), 02_seed.sql (synthetic demo data) and migrations/ (later
                table changes, applied by the service when it starts; see migrations/README.md)
tests/          247 pytest tests: every endpoint, every 6.3 error case, privacy and safety rules
evals/          AI evaluation: 30 labelled booking requests, 18 follow-up answers
postman/        collection for the team's shared Postman workspace
docs/           endpoints.md: the Part 7 handover notes, with real sample requests and responses
scripts/        end_visit.py: finishes a visit now, for demos
```

## Run it

You need Docker. For development without Docker containers for the service, you also need
[uv](https://docs.astral.sh/uv/).

```bash
cd mazen
cp .env.example .env          # then change POSTGRES_PASSWORD (in both places) and MEDASSIST_KEY
docker compose up --build
```

That starts three containers:

- **postgres** loads `sql/` on its first start.
- **mazen-service** serves M1–M13 on http://localhost:8100.
- **gateway-stub** runs on http://localhost:8200 and stands in for the gateway.

The service adds demo time slots for the next 21 days whenever it starts.

**While developing**, run only the database in Docker and the two apps with reload:

```bash
docker compose up -d postgres
uv sync
uv run uvicorn app.main:app --port 8100 --workers 1 --reload
uv run uvicorn gateway_stub.main:app --port 8200 --reload
```

Always use **one worker**: the scheduled jobs run inside the service, and a second worker would send every
reminder twice.

In VS Code, pick `mazen/.venv` as the Python interpreter, or the editor will say the packages aren't installed.

## Try it

Every endpoint is a `POST` with a JSON body and the `X-MedAssist-Key` header (the `MEDASSIST_KEY` from `.env`):

```bash
curl -X POST localhost:8100/appointments-parse-intent \
  -H "Content-Type: application/json" -H "X-MedAssist-Key: $(grep ^MEDASSIST_KEY .env | cut -d= -f2)" \
  -d '{"patient_id":"pat_001","text":"next week in the morning","language":"en","today":"2026-11-04"}'
```

**Postman:** import `postman/mazen-endpoints.postman_collection.json`, set the collection variable `key` to your
`MEDASSIST_KEY`, and run the folders in order. A follow-up only exists after a visit ends, so before folder 3 run
`uv run python -m scripts.end_visit <appointmentId>` with the id that M3 returned.

**Demo scenario 3** (appointment, reminder, follow-up), with the demo patients `pat_001`–`pat_003` and the clinic's
doctors `doc_003`–`doc_007` (Dr. Tarek Mansour, Internal Medicine; Dr. Sarah El-Masry, Cardiology; Dr. Ahmed Hassan,
Endocrinology & Diabetes; Dr. Nada Abdelrahman, Pulmonology; Dr. Karim Farouk, Pediatrics). They are the same as the team
database and the website's clinic pages, and the service writes them when it starts (`app/doctors.py`). `doc_001` and
`doc_002` from the first demo data keep their past visits but take no new bookings:

1. **Booking request:** the patient writes "next week in the morning" (M1), then picks a free slot (M2) and books it (M3).
2. **Reminder:** the reminder is due 24 hours before the visit. The job marks it `sent`, and M9 shows it with
   generic lock-screen text. Book a slot less than 24 hours away and it's sent within a minute.
3. **Visit ends:** `uv run python -m scripts.end_visit apt_0001` finishes that visit (only that one) and creates the
   check-in (M11). Its reminder is sent within a minute, and the website's Follow-ups page lists the check-in.
4. **Patient answers "worse"** (M12). They only see "Thank you. Your doctor will review your answers."
5. **Doctor's list:** the doctor sees the check-in flagged at the top (M13).

## Connect the web page

The page doesn't call the service directly: it sends GET/PUT/DELETE to `/api/...` paths, which the gateway
turns into the contract's POSTs. `gateway_stub` does that translation until the real gateway exists.

The browser only ever uses **one address, http://localhost:3000**. The website's dev server passes every
`/api/...` request on to the stub behind the scenes (the optional `API_PROXY_TARGET` in `../vite.config.ts`).

1. **Point the page at itself:** in the repository root, create `.env.local` with:

   ```
   VITE_API_BASE_URL=/
   API_PROXY_TARGET=http://localhost:8200
   VITE_API_KEY=anything
   ```

2. **Start the page:** `npm install && npm run dev`, then open http://localhost:3000.
3. **Switch the endpoints:** in the developer panel, set M1–M13 (and S4 for approvals) from `mock` to `real`.

Ports 8100 and 8200 still run, for the tests, curl, Postman and the evaluation, but you never open them in the
browser.

I clicked through every page in a real browser with M1–M13 and S4 set to `real`.

The stub follows the paths in the page's `*.http.ts` files, which differ from the paths in `endpoints.config.ts`.

## Changing the tables

Don't edit `sql/01_schema.sql`: add a numbered file to `sql/migrations/`, such as `001_add_visit_note.sql`. At every
start the service applies the files a database hasn't had yet, each completely or not at all, and records them in
`schema_migrations`. So the change reaches your database, the team's and Neon without anyone running it by hand. The
rules are in `sql/migrations/README.md`.

## Tests

```bash
docker compose up -d postgres
uv run pytest
```

The tests build their own database (`medassist_test`) and always use the fake AI. They cover, for every endpoint:

- the contract's fields
- every error code it lists
- the 6.3 cases: empty body, missing key, wrong value, unknown id, duplicate create, AI down

They also cover the safety rules:

- "worse" is always flagged, even with the AI down, and the AI can never remove the flag
- lock-screen text is always generic
- no health details in errors or logs
- the AI never sees patient ids or names

## The AI

All AI goes through the gateway's `/api/llm` (contract 5.2), so the service never talks to an AI provider.

- **A real model (Groq):** set these in `.env`, and restart `gateway_stub`:

  ```
  LLM_API_KEY=gsk_...
  LLM_BASE_URL=https://api.groq.com/openai/v1
  MODEL_NAME=openai/gpt-oss-120b
  ```

  Any OpenAI-compatible provider works the same way: only these three settings change.
  - **What the model receives:** only the prompts, never patient ids or names.
  - **Rate limits:** Groq's free plan allows only so many tokens a minute. When it answers `429`, the stub waits
    as long as Groq asks, but at most 10 seconds, because the page gives up after 15.
- **Fake AI:** with `LLM_API_KEY` empty, `gateway_stub` answers with simple keyword rules. That's enough for
  demos, but it is not a model.
- **Tests always use the fake AI,** even when `.env` has a key, so they never spend your Groq quota.
- **Evaluation:**
  - Run `uv run python -m evals.run_evals` with the gateway running. It writes `evals/results.md`, the Phase 4
    evidence.
  - When Groq's rate limit is hit, the script waits and retries that case, so a full run takes a few minutes.

## With the team's gateway

The team gateway (`../gateway/`) sends M1–M13 to this service when `MAZEN_SERVICE_URL` is set, and to n8n
otherwise.

**Who may ask for what.** Before forwarding, the gateway checks the signed-in user's token
(`gateway/core/ownership.py`). Any other id gets 403 `FORBIDDEN`:

- A patient may only send their own `patient_id` (M1, M3–M12), and may not open M13.
- A doctor may only open M13, with their own `doctor_id`.
- The admin may use any id. So may calls that carry only the gateway key and no sign-in: those are the team's own
  services.
- M2 (free slots) holds no patient data and has no check.

**The doctor's decision.** The gateway's `/api/approvals` updates M13's `approval_status` here for a
`followup_summary` (`/followups-approval`):

- The decision goes into the gateway's own table first. If this service then refuses it or can't be reached, that
  record is removed again, so the two never disagree.
- An approval (or an edit) is final: a second decision gets `ALREADY_REVIEWED`.
- A rejection is not final, because M13 has no "rejected" status. The summary stays `draft`, so the doctor can
  still edit or approve it, and the rejection stays in the audit log.

**The team's patients and doctors.** With `TEAM_SCHEMA` set (`public` in the team's database), the service reads
the team's tables:

- A patient who signed up on the website is added here the first time they book, or open their appointments,
  reminders or reminder settings. Without it they would get `PATIENT_NOT_FOUND`.
- The doctors come from the team's `doctors` table, read again every 10 minutes and whenever an unknown `doctor_id`
  arrives. A doctor the admin adds can be booked as soon as the website asks for their slots. One who stops taking
  bookings loses their free slots within 10 minutes (booked visits stay), and gets them back the same way.
- Without `TEAM_SCHEMA`, or if the team's tables can't be read, the demo patients and doctors are used.

**The team's Docker stack** (`../docker-compose.yml`) already runs it as `mazen-service`: the gateway has
`MAZEN_SERVICE_URL=http://mazen-service:8100`, and the service shares the team's database with
`DATABASE_SCHEMA=mazen`, so its tables (appointments, doctors, ...) live in their own schema and never meet the team's
tables of the same name. It creates and fills that schema on its first start, and reads the team's patients and
doctors with `TEAM_SCHEMA=public`. From the repository root:

```bash
docker compose up -d --build postgres gateway mazen-service
```

Ports 5432 and 8100 are the same as this folder's stack, so stop one before starting the other.

**In the cloud** (Render and Neon), one more web service from `mazen/Dockerfile`, with:

- `DATABASE_URL`: Neon's **direct** connection string, whose host has no `-pooler`. The pooled one can't keep the
  schema setting, so the service refuses to start on it and says why.
- `DATABASE_SCHEMA=mazen` and `TEAM_SCHEMA=public`
- `MEDASSIST_KEY` (any long secret), `GATEWAY_URL` (the gateway's address) and `GATEWAY_KEY` (its key)

Then on the gateway set `MAZEN_SERVICE_URL` to the service's address and `MAZEN_SERVICE_KEY` to its
`MEDASSIST_KEY`, and switch M1–M13 to `real` on the website. Without a real model behind the gateway, its stand-in
AI can't fill the allowed values of a check-in summary, so answering a check-in returns 502 (the answers and the flag
are still saved).

## ⚠ Open questions for the team

These are built in a reasonable way, but the contract doesn't decide them. Each one is marked ⚠ in the code.

| # | Question | Who | What the code does now |
|---|---|---|---|
| 1 | How does a doctor's approval (5.4) change M13's `approval_status`? | Karim | An extra endpoint `/followups-approval`, which both the team gateway's and the stub's `/api/approvals` call (one decision per summary). Karim's real approval gate should do the same |
| 2 | If the AI is down in M12, should the answer be 503 (contract) or 200? A retry gets `FOLLOWUP_ALREADY_ANSWERED` | Mahmoud | 503, answers and flag saved, summary added later by a job. The check-in page then asks M11: an answered check-in gets the thank-you instead of "Submission Failed" |
| 3 | The shape of the doctor alert, and whether "same" counts as "symptoms persist" | Karim | "same" is flagged; the flagged M13 item is the alert |
| 4 | ~~Where patients and doctors come from~~ **Decided 2026-12-04: the team's tables.** Medications and visit ids are still open | Mahmoud | With `TEAM_SCHEMA`, patients and doctors come from the team's tables (see "With the team's gateway"). Medications use a local stand-in table; `visit_0001` is made from `apt_0001` |
| 5 | Push or email for reminders | Team | None: `sent` reminders show in M9 and on the page's simulated lock screen |
| 6 | Which header the gateway expects for `/api/llm`, `/api/tts`, `/api/audit` | Mahmoud | `X-MedAssist-Key` with `GATEWAY_KEY` |
| 7 | ~~The page doesn't send `doctor_id` to M13~~ **Fixed 2026-12-03.** | Mahmoud | The page sends the logged-in doctor's id, and all its M7–M13 calls use the contract's addresses, like Mahmoud's gateway |
| 8 | Appointment and follow-up events for Mahmoud's briefing and Karim's timeline | Mahmoud, Karim | Nothing extra yet. They could read `appointments` and `followups` (ids only) |
| 9 | ~~M1's optional `follow_up` field (a question for what the patient left out)~~ **Decided 2026-12-01: no.** | Mahmoud | Removed: M1 sends only the contract's fields. Step 1 of the booking page asks for a missing day, time or doctor itself, as a short conversation, and M1 reads the answers |
| 10 | The warning-sign words that always flag a check-in (`WARNING_WORDS` in `app/follow_up_automation.py`). Is the list right? | Karim | 8 signs in English and Arabic. A match flags the check-in and names the sign in `flag_reason`; the AI can add signs the words miss |
| 11 | ~~The reminders page sorts handled reminders by the status `taken`, which isn't in the contract. The service sends `acknowledged` (contract 2.6 and M10), so in real mode a reminder marked Taken or Confirm shows only under "All", not under "Handled"~~ **Fixed 2026-12-03.** | Mahmoud | The page and its practice data use `acknowledged`; History shows answered and dismissed reminders |
| 12 | A slot that has already started gets 400 `INVALID_INPUT`, so the booking page shows its general message "The input provided is invalid or missing required fields." Could `SLOT_TAKEN` also cover "no longer available"? The page's own `SLOT_TAKEN` message already says so | Mahmoud | `INVALID_INPUT` with details `slot_id: this slot has already started` (M3, M6) |
| 13 | M1 has no field for an exact time ("at 4pm"), so the service writes it into `summary_text` as `HH:MM` and the booking page reads it back to put the nearest slots first. An optional field would be cleaner if the contract ever changes | Mahmoud | Works within the contract as is; without a time the slots stay earliest first |
| 14 | ~~M9 items didn't say what a reminder is about, so a check-in reminder could only be dismissed and the website couldn't find a patient's open check-ins~~ **Agreed 2026-12-03: contract 0.3.** | Mahmoud | M9 items have `source_id`: the check-in for a follow-up reminder, the appointment for an appointment reminder, `null` for medication |

## Known limits

- **Past slots:** M2 never offers one, and M3 and M6 refuse a slot that has already started with 400
  `INVALID_INPUT` (the contract has no closer code; open question 12).
- **Missed medication reminders:** these are created within 5 minutes of the patient's time. If the service is
  down for longer, that dose's reminder is skipped.
- **Check-in window:** a check-in stays open for 7 days. That's my choice; the contract doesn't say.
- **Time zone:** times use the contract's fixed +02:00, so Egypt's summer time isn't handled.
- **Fake audio:** the stub's audio URLs are made up and don't play.
- **Lock-screen language:** the lock-screen text is in the patient's language. Either way it never contains
  health details.
- **M9 `total`:** it counts the items returned, the same as the page's mock.

## Definition of Done (team plan)

- [x] M1–M13 match the contract's fields, status codes and error codes
- [x] Contracts documented: `docs/endpoints.md`
- [x] AI output is parsed and checked against its schema; one retry, then a safe fallback
- [x] Audit records for bookings, cancellations, reschedules and answers; AI calls are audited by the gateway
- [x] Only synthetic data; no keys committed (`.env` is git-ignored)
- [x] Tests for every endpoint including error cases (pytest, 247 tests), plus a Postman collection
- [x] AI drafts are labelled `draft` until a doctor approves them
- [x] Setup and demo steps documented (this file)
- [x] AI evaluation against a real model (Groq `openai/gpt-oss-120b`): `evals/results.md`
- [x] Reviewed by at least one teammate: Mahmoud's `../MAZEN_INTEGRATION_REVIEW.md` (its items for this service are
  fixed)
- [ ] Tested together with the other modules (needs their services)
- [ ] The ⚠ open questions answered by the team
