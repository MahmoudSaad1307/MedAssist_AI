# MedAssist AI: API Contract

---

### 1.1 The big picture

```
 My web page                My gateway                  Your n8n workflow
 -----------                ----------                  -----------------
 patient taps    ------>    forwards the   ------>      Webhook node receives
 "show slots"    request    request                     the input JSON
                                                              |
                                                       (you do the work:
                                                        database, AI, etc.)
                                                              |
 page shows      <------    forwards the   <------      Respond to Webhook node
 the slots       response   response                    sends the output JSON
```

The page never talks to n8n directly. It talks to my gateway, and the gateway talks to you. This means you can change things inside your workflow freely. Only the **input and output shape** is fixed.

### 1.2 One complete example, start to finish

The patient opens the booking page and wants to see free slots next week.

**Step 1. The page asks (I handle this part).** The gateway sends this to your webhook `appointments-slots`:

```json
{
  "date_from": "2026-11-09",
  "date_to": "2026-11-15",
  "time_of_day": "morning",
  "doctor_id": null
}
```

**Step 2. Your workflow does the work.** It looks up free slots in the database.

**Step 3. Your workflow answers (Respond to Webhook node), status 200:**

```json
{
  "items": [
    {
      "slot_id": "slot_20261110_0900_doc_003",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Demo Sample",
      "start": "2026-11-10T09:00:00+02:00",
      "end": "2026-11-10T09:30:00+02:00"
    }
  ],
  "total": 1
}
```

**Step 4. If something goes wrong,** for example the dates are invalid, your workflow answers with status 400 and:

```json
{
  "error": "date_to must be after date_from",
  "code": "INVALID_DATE_RANGE"
}
```

That is all an endpoint is. Input in, output out, errors in one fixed shape.

---

## Part 2: Rules for every endpoint

### 2.1 The 10 rules

1. **Use the exact field names** in this file. `slot_id` is not `slotId` and not `id`. Spelling and capital letters matter.
2. **n8n always receives a POST with a JSON body.** Even if the page "gets" or "deletes" something, I translate it. You only ever build POST webhooks. This keeps your life simple.
3. **Always end with a Respond to Webhook node.** Never let the workflow end without it, or the page waits forever.
4. **Return one JSON object**, not an array of items. (n8n sometimes returns `[ {...} ]`. We do not want that.)
5. **Return all fields listed, every time.** If a value is empty, send `null`. Do not leave the field out.
6. **Do not add extra fields** (like internal database columns). Only what the contract says.
7. **Errors use one shape:** `{ "error": "...", "code": "..." }` with the right status code (see 2.4).
8. **No hardcoded URLs, keys or passwords** inside workflows. Use n8n credentials and environment variables.
9. **Anything the patient will see stays a draft until a doctor approves it.**
10. **If you need to change the contract, tell me first** (Part 8). Never change the shape silently.

### 2.2 How to build every workflow (the same 5 steps)

```
Webhook  ->  Check input  ->  Do the work  ->  Shape the answer  ->  Respond to Webhook
                |                  |
                | (bad input)      | (something failed)
                v                  v
        Respond to Webhook   Respond to Webhook
        (400 + error JSON)   (error JSON + code)
```

1. **Webhook node.**
   - HTTP Method: `POST`
   - Path: exactly the path written in the contract (for example `appointments-slots`)
   - Authentication: **Header Auth**, credential named `medassist-webhook-key` (I will send you the key privately)
   - Respond: **Using 'Respond to Webhook' Node**
2. **Check the input** (IF node or Code node). Are the required fields present? Are the values allowed? If not, go straight to a Respond to Webhook node with status `400`.
3. **Do the work.** Database queries, AI calls, and so on. On nodes that can fail (database, AI), turn on **On Error: Continue (using error output)** and connect that output to an error response, so the workflow never crashes silently.
4. **Shape the answer** with a Code node so the JSON matches the contract exactly (same fields, same names, nothing extra).
5. **Respond to Webhook node.**
   - Respond With: `JSON` (or `First Incoming Item`)
   - Response Code: `200` (or `201` / `202` if the endpoint says so)
   - Body: the shaped JSON

**Important:**

- Activate the workflow and use the **Production URL** (it contains `/webhook/`), not the Test URL (`/webhook-test/`).
- Credential names must be the same on every machine so imports work: `medassist-postgres`, `medassist-webhook-key`.

### 2.3 Status codes we use

| Code  | Name                | When to use it                                                                          |
| ----- | ------------------- | --------------------------------------------------------------------------------------- |
| `200` | OK                  | It worked. Includes "found nothing" for list/search (see below).                        |
| `201` | Created             | You created something new (a booking, a content item).                                  |
| `202` | Accepted            | You received the job and continue working after replying (upload processing).           |
| `400` | Bad request         | The input is missing something or has a wrong value.                                    |
| `401` | Unauthorized        | The key header is missing or wrong (n8n's Header Auth does this for you).               |
| `403` | Forbidden           | The caller is not allowed to see this (example: patient asks for unapproved content).   |
| `404` | Not found           | The id they asked for does not exist.                                                   |
| `409` | Conflict            | The request is valid but clashes with the current state (slot already taken).           |
| `422` | Cannot process      | Input is fine but we cannot do it (AI could not understand the text, no sources found). |
| `500` | Server error        | Something unexpected broke in your workflow.                                            |
| `502` | Bad AI output       | The AI answered, but the answer was not valid.                                          |
| `503` | Service unavailable | The AI, speech, or another service is down.                                             |
| `504` | Timeout             | Something took too long.                                                                |

**"Found nothing" is not an error.** If a list is empty, or a search finds no good source, return `200` with an empty list. Errors are only for problems.

### 2.4 Error format

Every error, from every workflow, looks like this:

```json
{
  "error": "Slot already taken",
  "code": "SLOT_TAKEN"
}
```

| Field                | What it is                              | Who uses it                                          |
| -------------------- | --------------------------------------- | ---------------------------------------------------- |
| `error`              | A short, readable sentence in English   | People reading logs                                  |
| `code`               | A fixed CAPITAL_WORD that never changes | **My page.** It uses the code to decide what to show |
| `details` (optional) | A list of problems, mainly for `400`    | For example `[ "date_from is required" ]`            |

**Rules for errors:**

- The `code` must be one listed in the contract, so my page knows how to react. If you need a new code, ask me.
- **Never put health information in an error message** (no drug names, diagnoses, or lab values).

**Common codes (all endpoints):**

| Code                | Status | Meaning                                          |
| ------------------- | ------ | ------------------------------------------------ |
| `INVALID_INPUT`     | 400    | A required field is missing or has a wrong value |
| `UNAUTHORIZED`      | 401    | Missing or wrong key                             |
| `INTERNAL_ERROR`    | 500    | Unexpected failure                               |
| `AI_INVALID_OUTPUT` | 502    | AI answer did not match the required format      |
| `AI_UNAVAILABLE`    | 503    | AI service is down or timed out                  |
| `TIMEOUT`           | 504    | Took too long                                    |

Each endpoint below lists its own extra codes.

### 2.5 Data formats

| Thing            | Format                                | Example                            |
| ---------------- | ------------------------------------- | ---------------------------------- |
| Field names      | `snake_case` (lowercase, underscores) | `patient_id`                       |
| IDs              | Text strings, never numbers           | `"pat_001"`, `"apt_0001"`          |
| Date             | `YYYY-MM-DD`                          | `"2026-11-10"`                     |
| Time of day      | 24-hour `HH:MM`                       | `"09:30"`                          |
| Date and time    | ISO 8601 with time zone offset        | `"2026-11-10T09:30:00+02:00"`      |
| Language         | Two letters, lowercase                | `"ar"`, `"en"`                     |
| True / false     | `true` / `false` without quotes       | `"flagged": true`                  |
| Empty value      | `null` without quotes                 | `"doctor_id": null`                |
| Lists of results | An object with `items` and `total`    | `{ "items": [ ... ], "total": 3 }` |

**Time zone:** all times are Egypt time (`+02:00`) until we decide otherwise (see Part 8).

### 2.6 Allowed values (use only these words)

| Field                                 | Allowed values                                                        |
| ------------------------------------- | --------------------------------------------------------------------- |
| `language`                            | `ar`, `en`                                                            |
| `format` (reminder format)            | `text`, `visual`, `audio`                                             |
| `time_of_day`                         | `morning`, `afternoon`, `evening`, `any`                              |
| appointment `status`                  | `booked`, `cancelled`, `completed`, `missed`                          |
| reminder `type`                       | `appointment`, `medication`, `followup`                               |
| reminder `status`                     | `pending`, `sent`, `acknowledged`, `snoozed`, `dismissed`             |
| reminder `action`                     | `taken`, `snooze`, `dismiss`, `confirm`                               |
| reminder `icon`                       | `pill`, `calendar`, `heart`, `clipboard`                              |
| follow-up `status`                    | `pending`, `answered`, `expired`                                      |
| follow-up `trend`                     | `improving`, `same`, `worsening`, `unknown`                           |
| answer `input_method`                 | `text`, `choice`, `voice`                                             |
| answer `choice`                       | `better`, `same`, `worse`                                             |
| `review_status` (educational content) | `pending`, `approved`, `rejected`                                     |
| knowledge document `status`           | `uploaded`, `extracting`, `chunking`, `embedding`, `stored`, `failed` |
| search `relevance_label`              | `high`, `medium`, `low`                                               |

### 2.7 Privacy and safety rules (apply to everything)

- **Synthetic data only.** No real patients, ever.
- **Lock-screen text is always generic.** Never put a drug name, condition, or test result in it.
- **Do not log request bodies** in n8n (turn off saving execution data for successful runs where possible).
- **No diagnosis, no prescriptions, no treatment changes** in anything the AI writes.
- **AI output for patients stays a draft until a doctor approves it.**
- **Every audio has a transcript** (written text of the same content).
- **Every image has alt text** (a written description).
- **Every AI call is audited.** Calls through my `/llm` service are logged automatically. Other AI actions must call the audit service (Part 5.5).

---

## Part 3: Mazen's endpoints

Your area: appointments, reminders, follow-up.

**Quick list**

| #   | What it does                                | Your webhook path           |
| --- | ------------------------------------------- | --------------------------- |
| M1  | Understand "next week morning"              | `appointments-parse-intent` |
| M2  | List free slots                             | `appointments-slots`        |
| M3  | Book an appointment                         | `appointments-create`       |
| M4  | List a patient's appointments               | `appointments-list`         |
| M5  | Cancel an appointment                       | `appointments-cancel`       |
| M6  | Reschedule an appointment                   | `appointments-reschedule`   |
| M7  | Get reminder preferences                    | `preferences-get`           |
| M8  | Save reminder preferences                   | `preferences-update`        |
| M9  | List a patient's reminders                  | `reminders-list`            |
| M10 | Patient answers a reminder (taken / snooze) | `reminders-ack`             |
| M11 | Get a follow-up check-in                    | `followups-get`             |
| M12 | Patient submits follow-up answers           | `followups-reply`           |
| M13 | Doctor sees follow-up replies               | `followups-doctor-list`     |

### The appointment object

M3, M4, and M6 all return appointments in this shape:

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001",
  "doctor_id": "doc_003",
  "doctor_name": "Dr. Demo Sample",
  "start": "2026-11-10T09:00:00+02:00",
  "end": "2026-11-10T09:30:00+02:00",
  "status": "booked",
  "reminder_at": "2026-11-09T09:00:00+02:00"
}
```

`reminder_at` is the time of the 24-hour-before reminder.

---

### M1. Understand a booking request

**What it does:** The patient writes something like "next week in the morning". The AI turns it into dates. The page shows the result to the patient to confirm. **The AI never books by itself.**

**Webhook path:** `appointments-parse-intent`

**You receive:**

```json
{
  "patient_id": "pat_001",
  "text": "next week in the morning",
  "language": "en",
  "today": "2026-11-04"
}
```

| Field        | Required | Meaning                                        |
| ------------ | -------- | ---------------------------------------------- |
| `patient_id` | yes      | Who is asking                                  |
| `text`       | yes      | What the patient wrote (max 300 characters)    |
| `language`   | yes      | `ar` or `en`                                   |
| `today`      | yes      | Today's date, so "next week" can be calculated |

**You return (200):**

```json
{
  "intent": {
    "action": "book",
    "date_from": "2026-11-09",
    "date_to": "2026-11-15",
    "time_of_day": "morning",
    "doctor_id": null,
    "specialty": null
  },
  "summary_text": "Mon 9 Nov to Sun 15 Nov, morning",
  "confidence": 0.86
}
```

| Field                                  | Meaning                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `intent.action`                        | Always `"book"` for now                                                       |
| `intent.date_from`, `intent.date_to`   | The date range the patient meant                                              |
| `intent.time_of_day`                   | `morning`, `afternoon`, `evening`, or `any`                                   |
| `intent.doctor_id`, `intent.specialty` | Only if the patient mentioned them, otherwise `null`                          |
| `summary_text`                         | A readable sentence the page shows for confirmation (in the request language) |
| `confidence`                           | A number from 0 to 1                                                          |

**Possible errors**

| Code                    | Status | When                                            |
| ----------------------- | ------ | ----------------------------------------------- |
| `INVALID_INPUT`         | 400    | Missing field or text too long                  |
| `INTENT_NOT_UNDERSTOOD` | 422    | The AI cannot find any date or time in the text |
| `AI_UNAVAILABLE`        | 503    | AI is down                                      |
| `AI_INVALID_OUTPUT`     | 502    | AI answer was not valid                         |

---

### M2. List free slots

**Webhook path:** `appointments-slots`

**You receive:**

```json
{
  "date_from": "2026-11-09",
  "date_to": "2026-11-15",
  "time_of_day": "morning",
  "doctor_id": null
}
```

| Field                  | Required         | Meaning                             |
| ---------------------- | ---------------- | ----------------------------------- |
| `date_from`, `date_to` | yes              | Range to search (max 14 days)       |
| `time_of_day`          | no (use `"any"`) | Filter by part of the day           |
| `doctor_id`            | no (`null`)      | Only this doctor, or `null` for all |

**You return (200):**

```json
{
  "items": [
    {
      "slot_id": "slot_20261110_0900_doc_003",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Demo Sample",
      "start": "2026-11-10T09:00:00+02:00",
      "end": "2026-11-10T09:30:00+02:00"
    }
  ],
  "total": 1
}
```

Sort by `start`, earliest first. **No free slots is not an error:** return `"items": []` and `"total": 0`.

**Possible errors**

| Code                 | Status | When                                                             |
| -------------------- | ------ | ---------------------------------------------------------------- |
| `INVALID_INPUT`      | 400    | Missing field                                                    |
| `INVALID_DATE_RANGE` | 400    | `date_to` is before `date_from`, or range is longer than 14 days |
| `DOCTOR_NOT_FOUND`   | 404    | `doctor_id` does not exist                                       |

---

### M3. Book an appointment

**Webhook path:** `appointments-create`

**You receive:**

```json
{
  "patient_id": "pat_001",
  "slot_id": "slot_20261110_0900_doc_003",
  "reason_text": null
}
```

| Field         | Required | Meaning                                                                          |
| ------------- | -------- | -------------------------------------------------------------------------------- |
| `patient_id`  | yes      | Who books                                                                        |
| `slot_id`     | yes      | The slot from M2                                                                 |
| `reason_text` | no       | Short text from the patient (can be `null`). Treat it as private. Do not log it. |

**You return (201):** an appointment object (see above) with `"status": "booked"`. Also schedule the 24-hour reminder.

**Possible errors**

| Code                | Status | When                         |
| ------------------- | ------ | ---------------------------- |
| `INVALID_INPUT`     | 400    | Missing field                |
| `PATIENT_NOT_FOUND` | 404    | Unknown `patient_id`         |
| `SLOT_NOT_FOUND`    | 404    | Unknown `slot_id`            |
| `SLOT_TAKEN`        | 409    | Someone else booked it first |

---

### M4. List a patient's appointments

**Webhook path:** `appointments-list`

**You receive:**

```json
{
  "patient_id": "pat_001",
  "status": "booked"
}
```

`status` is optional: use `null` for all statuses.

**You return (200):**

```json
{
  "items": [
    {
      "appointment_id": "apt_0001",
      "patient_id": "pat_001",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Demo Sample",
      "start": "2026-11-10T09:00:00+02:00",
      "end": "2026-11-10T09:30:00+02:00",
      "status": "booked",
      "reminder_at": "2026-11-09T09:00:00+02:00"
    }
  ],
  "total": 1
}
```

Sort by `start`, earliest first. Empty is fine (`"items": []`).

**Possible errors:** `INVALID_INPUT` (400), `PATIENT_NOT_FOUND` (404).

---

### M5. Cancel an appointment

**Webhook path:** `appointments-cancel`

**You receive:**

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001"
}
```

**You return (200):**

```json
{
  "appointment_id": "apt_0001",
  "status": "cancelled"
}
```

Also cancel its scheduled reminder and free the slot.

**Possible errors**

| Code                       | Status | When                                         |
| -------------------------- | ------ | -------------------------------------------- |
| `INVALID_INPUT`            | 400    | Missing field                                |
| `APPOINTMENT_NOT_FOUND`    | 404    | Unknown id, or it belongs to another patient |
| `ALREADY_CANCELLED`        | 409    | Already cancelled                            |
| `APPOINTMENT_NOT_EDITABLE` | 409    | Already completed or in the past             |

---

### M6. Reschedule an appointment

**Webhook path:** `appointments-reschedule`

**You receive:**

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001",
  "new_slot_id": "slot_20261111_1000_doc_003"
}
```

**You return (200):** the updated appointment object. Move the reminder too, and free the old slot.

**Possible errors:** `INVALID_INPUT` (400), `APPOINTMENT_NOT_FOUND` (404), `SLOT_NOT_FOUND` (404), `SLOT_TAKEN` (409), `APPOINTMENT_NOT_EDITABLE` (409).

---

### M7. Get reminder preferences

**Webhook path:** `preferences-get`

**You receive:**

```json
{
  "patient_id": "pat_001"
}
```

**You return (200):**

```json
{
  "patient_id": "pat_001",
  "format": "visual",
  "times": ["08:00", "20:00"],
  "language": "ar",
  "updated_at": "2026-11-04T10:00:00+02:00"
}
```

If the patient has no saved preferences yet, return defaults: `"format": "text"`, `"times": ["09:00"]`, `"language": "en"`, `"updated_at": null`.

**Possible errors:** `INVALID_INPUT` (400), `PATIENT_NOT_FOUND` (404).

---

### M8. Save reminder preferences

**Webhook path:** `preferences-update`

**You receive:**

```json
{
  "patient_id": "pat_001",
  "format": "audio",
  "times": ["08:00", "20:00"],
  "language": "ar"
}
```

| Field      | Rules                                                 |
| ---------- | ----------------------------------------------------- |
| `format`   | `text`, `visual`, or `audio`                          |
| `times`    | List of `HH:MM`, between 1 and 6 items, no duplicates |
| `language` | `ar` or `en`                                          |

**You return (200):** the same shape as M7, with the new `updated_at`.

**Possible errors**

| Code                | Status | When                                                                |
| ------------------- | ------ | ------------------------------------------------------------------- |
| `INVALID_INPUT`     | 400    | Missing field, wrong `format`, wrong time format, more than 6 times |
| `PATIENT_NOT_FOUND` | 404    | Unknown `patient_id`                                                |

---

### M9. List a patient's reminders

**Webhook path:** `reminders-list`

**You receive:**

```json
{
  "patient_id": "pat_001",
  "status": null,
  "limit": 20
}
```

`status` is optional (`null` = all). `limit` is the maximum number of items (1 to 50); **default is 20 if omitted**.

**You return (200):**

```json
{
  "items": [
    {
      "reminder_id": "rem_0001",
      "type": "medication",
      "source_id": null,
      "format": "audio",
      "scheduled_at": "2026-11-04T20:00:00+02:00",
      "status": "pending",
      "lock_screen_text": "You have a reminder in MedAssist",
      "title": "Time for your evening medication",
      "body_text": "Take Demo-Drug 10 mg with water",
      "icon": "pill",
      "audio": {
        "url": "https://example.local/audio/rem_0001.mp3",
        "transcript": "It is time for your evening medication. Take Demo-Drug 10 milligrams with water."
      },
      "actions": ["taken", "snooze"]
    }
  ],
  "total": 1
}
```

| Field                | Meaning                                                                                                                 |
| -------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `lock_screen_text`   | **Always generic.** Never contains drug names, conditions or results. The page shows this on the simulated lock screen. |
| `title`, `body_text` | The real details. Shown **only inside the app** after the patient opens it.                                             |
| `format`             | The patient's chosen format at the time the reminder was created                                                        |
| `icon`               | One of the allowed icons. Used by the large visual card.                                                                |
| `audio.url`          | Only filled when `format` is `audio`, otherwise `null`. Get it from the TTS service (Part 5.1).                         |
| `audio.transcript`   | **Always filled when `audio.url` is filled.** The written version of the audio.                                         |
| `actions`            | Which buttons to show. Medication: `taken`, `snooze`. Appointment: `confirm`, `dismiss`. Follow-up: `dismiss`.          |
| `source_id`          | What the reminder is about: the check-in (`fu_…`, open it with M11) for `followup`, the appointment (`apt_…`) for `appointment`, `null` for `medication`. Always present. |

**Possible errors:** `INVALID_INPUT` (400), `PATIENT_NOT_FOUND` (404).

---

### M10. Patient answers a reminder

**Webhook path:** `reminders-ack`

**You receive:**

```json
{
  "reminder_id": "rem_0001",
  "patient_id": "pat_001",
  "action": "snooze",
  "snooze_minutes": 15
}
```

| Field            | Rules                                                                                  |
| ---------------- | -------------------------------------------------------------------------------------- |
| `action`         | `taken`, `snooze`, `dismiss`, or `confirm`                                             |
| `snooze_minutes` | Required only when `action` is `snooze`. Allowed: 5, 10, 15, 30, 60. Otherwise `null`. |

**You return (200):**

```json
{
  "reminder_id": "rem_0001",
  "status": "snoozed",
  "next_scheduled_at": "2026-11-04T20:15:00+02:00"
}
```

`next_scheduled_at` is `null` unless the reminder was snoozed. Status mapping: `taken` and `confirm` become `acknowledged`, `snooze` becomes `snoozed`, `dismiss` becomes `dismissed`.

**Possible errors**

| Code                       | Status | When                                                |
| -------------------------- | ------ | --------------------------------------------------- |
| `INVALID_INPUT`            | 400    | Missing field, wrong action, snooze without minutes |
| `REMINDER_NOT_FOUND`       | 404    | Unknown id, or it belongs to another patient        |
| `REMINDER_ALREADY_HANDLED` | 409    | Already acknowledged or dismissed                   |

---

### M11. Get a follow-up check-in

**What it is:** After a visit, the patient receives a short check-in with a few questions.

**Webhook path:** `followups-get`

**You receive:**

```json
{
  "followup_id": "fu_0001",
  "patient_id": "pat_001"
}
```

**You return (200):**

```json
{
  "followup_id": "fu_0001",
  "visit_id": "visit_0042",
  "status": "pending",
  "questions": [
    {
      "question_id": "q1",
      "text": "How are you feeling compared to your last visit?",
      "type": "choice",
      "choices": [
        { "value": "better", "label": "Better" },
        { "value": "same", "label": "The same" },
        { "value": "worse", "label": "Worse" }
      ]
    },
    {
      "question_id": "q2",
      "text": "Is there anything else you want your doctor to know?",
      "type": "free",
      "choices": []
    }
  ],
  "expires_at": "2026-11-11T23:59:00+02:00"
}
```

| Field                 | Meaning                                                                   |
| --------------------- | ------------------------------------------------------------------------- |
| `questions[].type`    | `choice` (tap one option) or `free` (type or record a voice answer)       |
| `questions[].choices` | The options for `choice` questions. Empty list `[]` for `free` questions. |
| `choices[].label`     | The text shown to the patient, in the patient's language                  |

Questions come from a fixed, doctor-approved set. The AI does not invent new medical questions.

**If the follow-up is already answered** (status = "answered"): return the check-in object as-is (read-only). Do **not** block it with an error. The patient or doctor may need to review what was submitted.

**Possible errors**

| Code                 | Status | When                                         |
| -------------------- | ------ | -------------------------------------------- |
| `INVALID_INPUT`      | 400    | Missing field                                |
| `FOLLOWUP_NOT_FOUND` | 404    | Unknown id, or it belongs to another patient |
| `FOLLOWUP_EXPIRED`   | 409    | Past `expires_at`                            |

---

### M12. Patient submits follow-up answers

**Webhook path:** `followups-reply`

**You receive:**

```json
{
  "followup_id": "fu_0001",
  "patient_id": "pat_001",
  "language": "ar",
  "answers": [
    {
      "question_id": "q1",
      "input_method": "choice",
      "choice": "worse",
      "text": null,
      "audio_url": null
    },
    {
      "question_id": "q2",
      "input_method": "voice",
      "choice": null,
      "text": "The pain is still there at night",
      "audio_url": "https://example.local/audio/answer_q2.wav"
    }
  ]
}
```

| Field          | Meaning                                                                                                                 |
| -------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `language`     | `ar` or `en`. Used to return `confirmation_message` in the patient's language.                           |
| `input_method` | How the patient answered: `choice`, `text`, or `voice`                                                                  |
| `choice`       | Filled only for `choice` answers                                                                                        |
| `text`         | For `text` answers: what they typed. For `voice` answers: the **transcript the patient already checked and corrected**. |
| `audio_url`    | Only for `voice` answers, otherwise `null`                                                                              |

**What you do:** save the answers, analyze them with the AI, and compute `trend` and `flagged`. If the patient reports symptoms that persist or get worse, create a doctor alert (through Karim's alert workflow when it is ready).

**You return (200):**

```json
{
  "followup_id": "fu_0001",
  "status": "answered",
  "confirmation_message": "Thank you. Your doctor will review your answers."
}
```

**Do not tell the patient whether they were flagged.** The patient only sees a calm confirmation. Flags go to the doctor (M13).

**Language note:** Return `confirmation_message` in the language sent in the request. If `language` is `ar`, the message must be in Arabic. Example for Arabic: `"شكراً لك. سيراجع طبيبك إجاباتك."`

**Possible errors**

| Code                        | Status | When                                                                          |
| --------------------------- | ------ | ----------------------------------------------------------------------------- |
| `INVALID_INPUT`             | 400    | Missing field, unknown `question_id`, answer does not match its question type |
| `FOLLOWUP_NOT_FOUND`        | 404    | Unknown id                                                                    |
| `FOLLOWUP_ALREADY_ANSWERED` | 409    | Already submitted                                                             |
| `FOLLOWUP_EXPIRED`          | 409    | Past `expires_at`                                                             |
| `AI_UNAVAILABLE`            | 503    | AI analysis is down (save the answers anyway if you can)                      |

---

### M13. Doctor sees follow-up replies

**Webhook path:** `followups-doctor-list`

**You receive:**

```json
{
  "doctor_id": "doc_003",
  "status": "answered",
  "flagged_only": false,
  "limit": 50
}
```

| Field          | Required     | Meaning                                               |
| -------------- | ------------ | ----------------------------------------------------- |
| `doctor_id`    | yes          | Only return follow-ups for patients of this doctor    |
| `status`       | no (`null`)  | Filter by status, or `null` for all                   |
| `flagged_only` | no (`false`) | `true` = return only flagged items                    |
| `limit`        | no (50)      | 1 to 100; default is 50 if omitted                    |

**You return (200):**

```json
{
  "items": [
    {
      "followup_id": "fu_0001",
      "patient_id": "pat_001",
      "patient_name": "Demo Patient One",
      "answered_at": "2026-11-05T09:12:00+02:00",
      "trend": "worsening",
      "flagged": true,
      "flag_reason": "Patient reports symptoms are worse",
      "ai_summary": "Patient says they feel worse and that pain continues at night.",
      "approval_status": "draft"
    }
  ],
  "total": 1
}
```

| Field             | Meaning                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------- |
| `trend`           | `improving`, `same`, `worsening`, or `unknown`                                           |
| `flag_reason`     | Short readable reason, or `null` if not flagged                                          |
| `ai_summary`      | A short AI summary. **It only restates what the patient said.** No diagnosis, no advice. |
| `approval_status` | `draft` until a doctor reviews it, then `approved`                                       |

Sort flagged first, then newest first.

**Possible errors:** `INVALID_INPUT` (400).

---

## Part 4: Nourhan's endpoints

Your area: medical knowledge (RAG) and educational content.

**Quick list**

| #   | What it does                           | Your webhook path              |
| --- | -------------------------------------- | ------------------------------ |
| N1  | Search the knowledge base              | `knowledge-search`             |
| N2  | Start processing an uploaded document  | `knowledge-documents-create`   |
| N3  | List documents                         | `knowledge-documents-list`     |
| N4  | Get one document's status              | `knowledge-documents-get`      |
| N5  | Delete a document                      | `knowledge-documents-delete`   |
| N6  | Process a document again               | `knowledge-documents-reingest` |
| N7  | List educational content               | `education-list`               |
| N8  | Get one educational content item       | `education-get`                |
| N9  | Generate educational content           | `education-generate`           |
| N10 | List content waiting for doctor review | `education-pending-list`       |

Approving or rejecting content is done by the shared approval service (Part 5.4), not by you.

### The source object

N1, N8, and N10 show where information came from, always in this shape:

**Note on page:** Use 
ull if the source is a web page or a document with no page numbers. Otherwise use the page number as an integer.

```json
{
  "document_id": "kdoc_0001",
  "title": "Example Guideline Title",
  "organization": "WHO",
  "year": 2023,
  "page": 14,
  "topic": "diabetes",
  "url": null
}
```

---

### N1. Search the knowledge base

**Webhook path:** `knowledge-search`

**You receive:**

```json
{
  "query": "What does a high HbA1c mean?",
  "language": "en",
  "filters": {
    "organization": null,
    "topic": null,
    "year_from": null
  },
  "top_k": 5
}
```

| Field      | Required       | Meaning                                    |
| ---------- | -------------- | ------------------------------------------ |
| `query`    | yes            | The question (max 500 characters)          |
| `language` | yes            | `ar` or `en`                               |
| `filters`  | yes            | All three inside can be `null` (no filter) |
| `top_k`    | no (default 5) | Maximum passages to return (1 to 10)       |

**You return (200) when sources are found:**

```json
{
  "query": "What does a high HbA1c mean?",
  "answerable": true,
  "message": null,
  "results": [
    {
      "chunk_id": "chunk_000123",
      "text": "Example passage text taken from the source document.",
      "score": 0.82,
      "relevance_label": "high",
      "source": {
        "document_id": "kdoc_0001",
        "title": "Example Guideline Title",
        "organization": "WHO",
        "year": 2023,
        "page": 14,
        "topic": "diabetes",
        "url": null
      }
    }
  ],
  "total": 1
}
```

**You return (200) when nothing reliable is found:**

```json
{
  "query": "What does a high HbA1c mean?",
  "answerable": false,
  "message": "No reliable source found for this question",
  "results": [],
  "total": 0
}
```

| Field             | Meaning                                                                                                                 |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `answerable`      | `false` when no passage is good enough. **This is the "decline instead of guessing" rule.**                             |
| `score`           | A number from 0 to 1 (higher is more similar)                                                                           |
| `relevance_label` | `high` (0.75 or more), `medium` (0.50 to 0.74), `low` (below 0.50). Nourhan may adjust these cutoffs, but must tell me. |
| `results[].text`  | The passage exactly as stored. Not rewritten by AI.                                                                     |

Passages with a score below your minimum cutoff are not returned. If every passage is below it, return `answerable: false`.

**Possible errors**

| Code                   | Status | When                                                |
| ---------------------- | ------ | --------------------------------------------------- |
| `INVALID_INPUT`        | 400    | Missing field, `top_k` out of range, query too long |
| `UNSUPPORTED_LANGUAGE` | 400    | Language is not `ar` or `en`                        |
| `AI_UNAVAILABLE`       | 503    | Embedding service is down                           |

---

### N2. Start processing an uploaded document

**How uploads work:** The patient or admin uploads a file on my page. **My gateway receives the file and saves it.** Your workflow does not handle the file upload. You receive a link to the saved file.

**Webhook path:** `knowledge-documents-create`

**You receive:**

```json
{
  "file_url": "http://gateway:8000/files/example_guideline.pdf",
  "original_filename": "example_guideline.pdf",
  "title": "Example Guideline Title",
  "organization": "WHO",
  "year": 2023,
  "topic": "diabetes",
  "language": "en",
  "uploaded_by": "user_001"
}
```

**You return immediately (202):**

```json
{
  "document_id": "kdoc_0001",
  "status": "uploaded"
}
```

**Important: respond first, then continue.** Processing a document takes time, and the page cannot wait. So:

1. Create the document row and send the Respond to Webhook node (`202`) **right away**.
2. After that node, keep going in the same workflow: download the file, extract text, chunk, embed, store.
3. At each step, update the `status` in the `knowledge_documents` table: `extracting`, `chunking`, `embedding`, `stored`. Also set `chunk_count` at the end.
4. If something fails, set `status` to `failed` and fill `error_message` with a short sentence.

My page checks progress by calling N4 every few seconds.

**How to download the file from your workflow:** Use an HTTP Request node with:
- URL: the value of ile_url exactly as received
- Header: X-MedAssist-Key: <same key you use on your webhooks>
- Method: GET

The URL is on the same internal network as your n8n instance. If the download fails (HTTP error or no response), set status to ailed and error_message to "Could not download source file", then stop.

**Possible errors**

| Code                    | Status | When                            |
| ----------------------- | ------ | ------------------------------- |
| `INVALID_INPUT`         | 400    | Missing field                   |
| `UNSUPPORTED_FILE_TYPE` | 400    | Not a PDF, DOCX or TXT          |
| `FILE_NOT_FOUND`        | 404    | `file_url` cannot be downloaded |

---

### N3. List documents

**Webhook path:** `knowledge-documents-list`

**You receive:**

```json
{
  "status": null,
  "topic": null,
  "limit": 50
}
```

**You return (200):**

```json
{
  "items": [
    {
      "document_id": "kdoc_0001",
      "title": "Example Guideline Title",
      "organization": "WHO",
      "year": 2023,
      "topic": "diabetes",
      "language": "en",
      "status": "stored",
      "chunk_count": 148,
      "error_message": null,
      "uploaded_at": "2026-11-04T11:30:00+02:00"
    }
  ],
  "total": 1
}
```

Newest first. Empty is fine.

**Possible errors:** `INVALID_INPUT` (400).

---

### N4. Get one document's status

**Webhook path:** `knowledge-documents-get`

**You receive:**

```json
{
  "document_id": "kdoc_0001"
}
```

**You return (200):** one document object (the same shape as one item in N3).

**Possible errors:** `INVALID_INPUT` (400), `DOCUMENT_NOT_FOUND` (404).

---

### N5. Delete a document

**Webhook path:** `knowledge-documents-delete`

**You receive:**

```json
{
  "document_id": "kdoc_0001"
}
```

**You return (200):**

```json
{
  "document_id": "kdoc_0001",
  "deleted": true
}
```

Delete the document row **and all its chunks from the vector database**. Otherwise search will keep returning passages from a deleted document.

**Possible errors:** `INVALID_INPUT` (400), `DOCUMENT_NOT_FOUND` (404), `DOCUMENT_IN_USE` (409, if educational content still cites it and you decide to block deletion).

---

### N6. Process a document again

**Webhook path:** `knowledge-documents-reingest`

**You receive:**

```json
{
  "document_id": "kdoc_0001"
}
```

**You return (202):**

```json
{
  "document_id": "kdoc_0001",
  "status": "uploaded"
}
```

Delete the old chunks first, then repeat the same steps as N2 (respond first, continue after).

**Possible errors:** `INVALID_INPUT` (400), `DOCUMENT_NOT_FOUND` (404).

---

### N7. List educational content

**Webhook path:** `education-list`

**You receive:**

```json
{
  "audience": "patient",
  "topic": null,
  "language": "ar"
}
```

| Field      | Meaning                                                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `audience` | `patient` or `doctor`. **For `patient`, return only items with `review_status` = `approved`.** For `doctor`, return everything. |
| `topic`    | Filter by topic, or `null`                                                                                                      |
| `language` | `ar`, `en`, or `null` for both                                                                                                  |

**You return (200):**

```json
{
  "items": [
    {
      "content_id": "edu_0001",
      "topic": "hba1c",
      "language": "ar",
      "title": "ما هو السكر التراكمي؟",
      "review_status": "approved",
      "updated_at": "2026-11-04T12:00:00+02:00"
    }
  ],
  "total": 1
}
```

**Possible errors:** `INVALID_INPUT` (400), `UNSUPPORTED_LANGUAGE` (400).

---

### N8. Get one educational content item

**Webhook path:** `education-get`

**You receive:**

```json
{
  "content_id": "edu_0001",
  "audience": "patient"
}
```

**You return (200):**

```json
{
  "content_id": "edu_0001",
  "topic": "hba1c",
  "language": "en",
  "title": "What is HbA1c?",
  "text": "Plain-language explanation written only from the cited sources.",
  "caption": "A simple diagram of how HbA1c reflects average blood sugar.",
  "image": {
    "url": "https://example.local/images/hba1c.png",
    "alt_text": "Diagram showing blood sugar levels over three months being averaged into one HbA1c number."
  },
  "audio": {
    "url": null,
    "transcript": "Spoken version of the same explanation, written out."
  },
  "sources": [
    {
      "document_id": "kdoc_0001",
      "title": "Example Guideline Title",
      "organization": "WHO",
      "year": 2023,
      "page": 14,
      "topic": "diabetes",
      "url": null
    }
  ],
  "review_status": "approved",
  "reviewed_by": "doc_003",
  "reviewed_at": "2026-11-04T13:00:00+02:00",
  "translations": [{ "language": "ar", "content_id": "edu_0002" }],
  "updated_at": "2026-11-04T12:00:00+02:00"
}
```

| Field                        | Rules                                                                                                           |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `image`                      | Can be `null` if there is no illustration. **If there is an image, `alt_text` and `caption` must be filled.**   |
| `audio.url`                  | `null` if audio is not generated yet                                                                            |
| `audio.transcript`           | **Always filled**, even if there is no audio file                                                               |
| `sources`                    | Must not be empty. Content without sources must never be created.                                               |
| `reviewed_by`, `reviewed_at` | `null` while `pending`                                                                                          |
| `translations`               | Other language versions of the same topic. The page uses this for the language switch. Empty list `[]` if none. |

**Possible errors**

| Code                   | Status | When                                                    |
| ---------------------- | ------ | ------------------------------------------------------- |
| `INVALID_INPUT`        | 400    | Missing field                                           |
| `CONTENT_NOT_FOUND`    | 404    | Unknown id                                              |
| `CONTENT_NOT_APPROVED` | 403    | `audience` is `patient` and the content is not approved |

**Audience rules:** When `audience` is `doctor`, return the item regardless of `review_status` (pending, approved, **and** rejected). Doctors must be able to see rejected content to understand why it was rejected.

---

### N9. Generate educational content

**Webhook path:** `education-generate`

**You receive:**

```json
{
  "topic": "hba1c",
  "languages": ["en", "ar"],
  "requested_by": "user_001"
}
```

**What you do:**

1. Search the knowledge base for the topic (same logic as N1).
2. If no reliable passages are found, stop and return `NO_SOURCES_FOUND`. **Do not write content from the AI's own knowledge.**
3. Ask the AI to write the explanation **using only the retrieved passages**, then translate it.
4. Create a caption, image alt text, and audio transcript for each language.
5. Save each version with `review_status` = `pending`.

**You return (201):**

```json
{
  "items": [
    { "content_id": "edu_0001", "language": "en", "review_status": "pending" },
    { "content_id": "edu_0002", "language": "ar", "review_status": "pending" }
  ]
}
```

**Important — timing:** Generating content in two languages (en + ar) with RAG retrieval + translation will almost certainly take longer than 60 seconds. **Nourhan: before building this endpoint, time a test run and tell Mahmoud.** If it exceeds 60 seconds, we will switch N9 to the same async pattern as N2 (respond 202 immediately, process in the background, page polls N8 for the result).

**Possible errors**

| Code                   | Status | When                                                     |
| ---------------------- | ------ | -------------------------------------------------------- |
| `INVALID_INPUT`        | 400    | Missing field                                            |
| `UNSUPPORTED_LANGUAGE` | 400    | A language is not `ar` or `en`                           |
| `NO_SOURCES_FOUND`     | 422    | The knowledge base has nothing reliable about this topic |
| `AI_INVALID_OUTPUT`    | 502    | AI answer was not valid                                  |
| `AI_UNAVAILABLE`       | 503    | AI is down                                               |

---

### N10. List content waiting for doctor review

**Webhook path:** `education-pending-list`

**You receive:**

```json
{
  "language": null,
  "limit": 50
}
```

**You return (200):**

```json
{
  "items": [
    {
      "content_id": "edu_0001",
      "topic": "hba1c",
      "language": "en",
      "title": "What is HbA1c?",
      "text": "Plain-language explanation written only from the cited sources.",
      "caption": "A simple diagram of how HbA1c reflects average blood sugar.",
      "alt_text": "Diagram showing blood sugar levels over three months being averaged into one HbA1c number.",
      "image_url": "https://example.local/images/hba1c.png",
      "audio_transcript": "Spoken version of the same explanation, written out.",
      "source_passages": [
        {
          "chunk_id": "chunk_000123",
          "text": "Example passage text taken from the source document.",
          "source": {
            "document_id": "kdoc_0001",
            "title": "Example Guideline Title",
            "organization": "WHO",
            "year": 2023,
            "page": 14,
            "topic": "diabetes",
            "url": null
          }
        }
      ],
      "created_at": "2026-11-04T12:00:00+02:00"
    }
  ],
  "total": 1
}
```

| Field             | Meaning                                                                                                       |
| ----------------- | ------------------------------------------------------------------------------------------------------------- |
| `image_url`       | The image URL if one was generated, otherwise `null`. Doctors must see the image to properly review it.      |
| `audio_transcript`| The transcript of the audio (always filled even if no audio file exists yet).                                 |
| `source_passages` | The exact passages the content was written from. Shown side by side with the generated text so the doctor can verify nothing was invented. |

Only items with `review_status` = `pending`. Oldest first.

**Possible errors:** `INVALID_INPUT` (400).

---

## Part 5: Services I provide (you can call these)

These are shared services. You call them from your workflows with an HTTP Request node. The base URL goes in an n8n variable (`GATEWAY_URL`). All calls need the same header: `X-MedAssist-Key`.

Everything in this part is a **first version**. Tell me if something is missing.

### 5.1 Text to speech (TTS)

Turns text into an audio file.

**Call:** `POST {GATEWAY_URL}/api/tts`

**Send:**

```json
{
  "text": "It is time for your evening medication.",
  "language": "en",
  "voice": null,
  "speed": 1.0
}
```

| Field      | Rules                               |
| ---------- | ----------------------------------- |
| `text`     | Required. Max 5000 characters.      |
| `language` | Required. `ar` or `en`.             |
| `voice`    | Optional (`null` = default voice)   |
| `speed`    | Optional. 0.75 to 2.0. Default 1.0. |

**You get (200):**

```json
{
  "audio_url": "https://example.local/audio/abc123.mp3",
  "duration_seconds": 4.2,
  "characters": 40
}
```

**Errors:** `INVALID_INPUT` (400), `TEXT_TOO_LONG` (400), `TTS_UNAVAILABLE` (503).

Always keep the `text` you sent. It is the **transcript** that must be shown next to the audio.

### 5.2 AI model (LLM)

All AI calls go through this service. **Do not connect an AI provider directly in your workflow.** Reasons: the key stays secret, we can change the model in one place, and every call is logged automatically.

**Call:** `POST {GATEWAY_URL}/api/llm`

**Send:**

```json
{
  "workflow_id": "appointments-parse-intent",
  "prompt_version": "intent_v1",
  "system_prompt": "You extract appointment dates from patient text. Output JSON only. Never invent dates.",
  "user_prompt": "Today is 2026-11-04. Text: next week in the morning",
  "response_schema": {
    "type": "object",
    "properties": {
      "date_from": { "type": "string" },
      "date_to": { "type": "string" },
      "time_of_day": { "type": "string" }
    },
    "required": ["date_from", "date_to", "time_of_day"]
  },
  "temperature": 0.2
}
```

| Field             | Rules                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------- |
| `workflow_id`     | Required. Your webhook path. Used for the audit log.                                                             |
| `prompt_version`  | Required. A name you choose, like `intent_v1`. Change it whenever you change the prompt. Used for the audit log. |
| `system_prompt`   | Required. The rules for the AI.                                                                                  |
| `user_prompt`     | Required. The actual input.                                                                                      |
| `response_schema` | Optional. If you give a JSON schema, the answer is forced into that shape. Use `null` for free text.             |
| `temperature`     | Optional. 0 to 1. Use low values (0 to 0.3) for medical-related work.                                            |

**You get (200):**

```json
{
  "output": {
    "date_from": "2026-11-09",
    "date_to": "2026-11-15",
    "time_of_day": "morning"
  },
  "model": "cloud-model-name",
  "prompt_version": "intent_v1",
  "latency_ms": 1200
}
```

`output` is an object when you sent a `response_schema`, and a plain text string when you did not.

**Errors:** `INVALID_INPUT` (400), `INPUT_TOO_LONG` (400), `AI_INVALID_OUTPUT` (502, the answer did not match your schema even after one automatic retry), `AI_UNAVAILABLE` (503).

**Prompt rules for everyone:**

- Always tell the AI: use only the given information, never invent, no diagnosis, no prescriptions, no treatment advice.
- Send as little patient information as possible. Use ids, not names, unless the task needs a name.

This call is **logged in the audit log automatically** (time, model, prompt version, workflow id).

### 5.3 Embeddings (Nourhan)

Turns text into numbers (vectors) for search.

**Call:** `POST {GATEWAY_URL}/api/embed`

**Send:**

```json
{
  "texts": ["first passage", "second passage"]
}
```

Max 64 texts per call, max 2000 characters each.

**You get (200):**

```json
{
  "vectors": [
    [0.012, -0.034],
    [0.056, 0.001]
  ],
  "model": "embedding-model-name",
  "dimensions": 1536
}
```

(The vectors above are shortened. Real ones have `dimensions` numbers.)

**Errors:** `INVALID_INPUT` (400), `AI_UNAVAILABLE` (503).

**Important:** the embedding model decides the vector size (`dimensions`). Nourhan must create the vector collection with exactly that size, and use the **same model** for storing and for searching. Changing the model later means re-embedding every document. Decide this **before** ingesting anything.

### 5.4 Approval service (temporary version)

A doctor approves, edits, or rejects AI-made content. Karim is building the real approval gate. Until then I provide a simple version with the **same shape**, so nothing changes when Karim's replaces it.

**Call:** `POST {GATEWAY_URL}/api/approvals`

**Send:**

```json
{
  "entity_type": "education_content",
  "entity_id": "edu_0001",
  "decision": "approve",
  "reviewer_id": "doc_003",
  "edited_fields": null,
  "reason": null
}
```

| Field           | Rules                                                                                                             |
| --------------- | ----------------------------------------------------------------------------------------------------------------- |
| `entity_type`   | `education_content`, `followup_summary`, and others added later                                                   |
| `decision`      | `approve`, `edit`, or `reject`                                                                                    |
| `edited_fields` | Only for `edit`. An object with the changed fields, for example `{ "text": "Corrected text" }`. Otherwise `null`. |
| `reason`        | Required for `reject`. Otherwise `null`.                                                                          |

**You get (200):**

```json
{
  "entity_type": "education_content",
  "entity_id": "edu_0001",
  "review_status": "approved",
  "reviewed_by": "doc_003",
  "reviewed_at": "2026-11-04T13:00:00+02:00"
}
```

With `edit`, the changes are saved **and** the item becomes `approved`.

**Errors:** `INVALID_INPUT` (400), `ENTITY_NOT_FOUND` (404), `ALREADY_REVIEWED` (409).

### 5.5 Audit log

Every AI action must leave a record. Calls to `/api/llm` are logged automatically. If your workflow does anything else with AI, or any important action (a booking, an approval), call this.

**Call:** `POST {GATEWAY_URL}/api/audit`

**Send:**

```json
{
  "actor": "user_001",
  "action": "education_generated",
  "workflow_id": "education-generate",
  "entity_type": "education_content",
  "entity_id": "edu_0001",
  "model": "cloud-model-name",
  "prompt_version": "explain_v1"
}
```

`model` and `prompt_version` can be `null` when no AI was used. **Do not put health details in this record.** Ids only.

**You get (200):**

```json
{
  "audit_id": "aud_000001"
}
```

If the audit call fails, do not block the user's action, but do send the error to the workflow's error output so we notice.

### 5.6 Speech to text (Beshoy's service, placeholder)

Used by Mazen's follow-up voice answers. Beshoy owns the real one. This is only the shape we agree on so Mazen can build against it.

**Call:** `POST {GATEWAY_URL}/api/transcribe`

**Send:**

```json
{
  "audio_url": "https://example.local/audio/answer_q2.wav",
  "language": "en"
}
```

**You get (200):**

```json
{
  "transcript": "The pain is still there at night",
  "language": "en",
  "duration_seconds": 3.1
}
```

The patient always reviews and corrects the transcript before it is submitted (M12 receives the corrected text).

**Errors:** `INVALID_INPUT` (400), `AUDIO_NOT_FOUND` (404), `TRANSCRIPTION_FAILED` (502), `STT_UNAVAILABLE` (503).

---

## Part 6: How to test your workflow

You do not need my page to test. Use **Postman** (or Insomnia, or `curl`).

### 6.1 Test one endpoint

1. Open Postman. Create a request: method `POST`, URL = your **Production** webhook URL (it contains `/webhook/`).
2. Headers:
   - `Content-Type: application/json`
   - `X-MedAssist-Key: <the key I sent you>`
3. Body: choose `raw` and `JSON`, then paste the example input from this file.
4. Send it. Compare the response with the example output in this file.

Or with `curl`:

```bash
curl -X POST "https://YOUR-N8N-HOST/webhook/appointments-slots" \
  -H "Content-Type: application/json" \
  -H "X-MedAssist-Key: YOUR_KEY" \
  -d '{"date_from":"2026-11-09","date_to":"2026-11-15","time_of_day":"morning","doctor_id":null}'
```

### 6.2 Check every time

- [ ] The status code is the one the contract says
- [ ] The response is **one object**, not a list wrapped in `[ ]`
- [ ] Every field in the contract is present (use `null` for empty)
- [ ] Field names match exactly (spelling, lowercase, underscores)
- [ ] There are no extra fields
- [ ] Dates and times use the formats in 2.5
- [ ] Values are from the allowed lists in 2.6

### 6.3 Test the errors too (this is where most problems hide)

For each endpoint, try:

| Test                                             | Expected result                                       |
| ------------------------------------------------ | ----------------------------------------------------- |
| Send an empty body `{}`                          | `400` with `INVALID_INPUT`                            |
| Leave out one required field                     | `400` with `INVALID_INPUT`                            |
| Use a wrong value (`"format": "video"`)          | `400` with `INVALID_INPUT`                            |
| Use an id that does not exist                    | `404` with the specific `_NOT_FOUND` code             |
| Send the same request twice (for create actions) | The second one gives `409` when the contract says so  |
| Turn off the AI or give it nonsense              | `503` or `502`, with the error shape, **not** a crash |
| Send without the `X-MedAssist-Key` header        | `401`                                                 |

Every one of these must return `{ "error": "...", "code": "..." }`, never a blank page or a raw n8n error.

---

## Part 7: What to send me when you finish

For **each workflow**, send:

1. **The workflow export.** In n8n: open the workflow, click the `...` menu, then **Download**. You get a `.json` file. Name it after the webhook path, for example `appointments-slots.json`.
2. **The SQL for any new table or column** you added, as a `.sql` file.
3. **A short README** (copy the template below).
4. **Your test results**: a screenshot or a note saying which tests in 6.2 and 6.3 passed.

**Before you export, check:**

- [ ] No passwords, keys, tokens, or real URLs inside nodes (use credentials and variables)
- [ ] Credentials are named `medassist-postgres` and `medassist-webhook-key`
- [ ] The webhook path matches the contract exactly
- [ ] Every path ends in a Respond to Webhook node (success **and** every error)

**README template:**

```
Workflow: appointments-slots
Webhook path: appointments-slots
Method: POST
Needs: Postgres (medassist-postgres), GATEWAY_URL (only if it calls AI or TTS)
Tables used: appointments, doctor_slots
New tables or columns: none
Tested with: Postman, all cases in 6.2 and 6.3
Known limits: only returns the next 14 days
Sample request: (paste one)
Sample response: (paste one)
```

**How we merge:** I import your workflow into the shared n8n, switch my page from mock to your real endpoint, and we run your tests together. If the contract was followed, only small fixes are needed.

---

## Part 8: Changing this contract

The contract can change. What must not happen is a **silent** change.

**If you need a change** (a new field, a different name, a new error code):

1. Message me with: the endpoint, what you want to change, and why.
2. I update this file, raise the version number (0.1 to 0.2), and add a line to the changelog below.
3. I tell everyone. Then both sides update.

**Safe changes** (do not break my page): adding a **new optional** field in a response, adding a new endpoint.
**Breaking changes** (must be agreed first): renaming or removing a field, changing a type, changing a status code, changing allowed values.

### Changelog

| Version | Date       | Change      |
| ------- | ---------- | ----------- |
| 0.3     | 2026-12-03 | Added `source_id` to M9 items (safe change: a new response field), so a follow-up reminder can open its check-in |
| 0.2     | 2026-11-04 | Added `doctor_id` to M13 input; added `language` to M12 input with Arabic confirmation message example; added `limit` defaults for M9 and M13; added N2 file-download auth note; added `image_url` to N10 items; added N9 async timing warning; clarified `page` nullable in source object; clarified M11 behavior for already-answered follow-ups; clarified N8 doctor audience sees all statuses |
| 0.1     | 2026-11-04 | First draft |

### Open items (to decide)

| #   | Question                                                              | Who decides                    |
| --- | --------------------------------------------------------------------- | ------------------------------ |
| 1   | The n8n host URL and the shared webhook key                           | Mahmoud (sent privately)       |
| 2   | Time zone for all times (currently Egypt, `+02:00`)                   | Team                           |
| 3   | AI provider and model behind `/api/llm` and `/api/embed`              | Mahmoud                        |
| 4   | Embedding model and vector size                                       | Nourhan (before any ingestion) |
| 5   | Relevance cutoffs for `high` / `medium` / `low` and the minimum score | Nourhan                        |
| 6   | Real approval gate replacing 5.4                                      | Karim                          |
| 7   | Real transcription service replacing 5.6                              | Beshoy                         |

---

## Appendix: all endpoints on one page

| ID  | Page calls                                   | Your webhook path              | Success | Owner               |
| --- | -------------------------------------------- | ------------------------------ | ------- | ------------------- |
| M1  | `POST /api/appointments/parse-intent`        | `appointments-parse-intent`    | 200     | Mazen               |
| M2  | `GET /api/appointments/slots`                | `appointments-slots`           | 200     | Mazen               |
| M3  | `POST /api/appointments`                     | `appointments-create`          | 201     | Mazen               |
| M4  | `GET /api/appointments`                      | `appointments-list`            | 200     | Mazen               |
| M5  | `DELETE /api/appointments/:id`               | `appointments-cancel`          | 200     | Mazen               |
| M6  | `PUT /api/appointments/:id`                  | `appointments-reschedule`      | 200     | Mazen               |
| M7  | `GET /api/patients/:id/preferences`          | `preferences-get`              | 200     | Mazen               |
| M8  | `PUT /api/patients/:id/preferences`          | `preferences-update`           | 200     | Mazen               |
| M9  | `GET /api/reminders`                         | `reminders-list`               | 200     | Mazen               |
| M10 | `POST /api/reminders/:id/ack`                | `reminders-ack`                | 200     | Mazen               |
| M11 | `GET /api/followups/:id`                     | `followups-get`                | 200     | Mazen               |
| M12 | `POST /api/followups/:id/reply`              | `followups-reply`              | 200     | Mazen               |
| M13 | `GET /api/doctor/followups`                  | `followups-doctor-list`        | 200     | Mazen               |
| N1  | `POST /api/knowledge/search`                 | `knowledge-search`             | 200     | Nourhan             |
| N2  | `POST /api/knowledge/documents`              | `knowledge-documents-create`   | 202     | Nourhan             |
| N3  | `GET /api/knowledge/documents`               | `knowledge-documents-list`     | 200     | Nourhan             |
| N4  | `GET /api/knowledge/documents/:id`           | `knowledge-documents-get`      | 200     | Nourhan             |
| N5  | `DELETE /api/knowledge/documents/:id`        | `knowledge-documents-delete`   | 200     | Nourhan             |
| N6  | `POST /api/knowledge/documents/:id/reingest` | `knowledge-documents-reingest` | 202     | Nourhan             |
| N7  | `GET /api/education`                         | `education-list`               | 200     | Nourhan             |
| N8  | `GET /api/education/:id`                     | `education-get`                | 200     | Nourhan             |
| N9  | `POST /api/education/generate`               | `education-generate`           | 201     | Nourhan             |
| N10 | `GET /api/education/pending`                 | `education-pending-list`       | 200     | Nourhan             |
| S1  | `POST /api/tts`                              | (mine)                         | 200     | Mahmoud             |
| S2  | `POST /api/llm`                              | (mine)                         | 200     | Mahmoud             |
| S3  | `POST /api/embed`                            | (mine)                         | 200     | Mahmoud             |
| S4  | `POST /api/approvals`                        | (mine, temporary)              | 200     | Mahmoud, then Karim |
| S5  | `POST /api/audit`                            | (mine, temporary)              | 200     | Mahmoud, then Karim |
| S6  | `POST /api/transcribe`                       | (placeholder)                  | 200     | Beshoy              |
