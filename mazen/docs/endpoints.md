# Mazen's endpoints: handover notes (api-contract.md Part 7)

One section per endpoint, in the Part 7 README format. The samples are real: they were produced by running the
service. Every endpoint is a `POST` with a JSON body and needs the `X-MedAssist-Key` header; a missing or
wrong key gets `401 UNAUTHORIZED`, and unexpected failures get `500 INTERNAL_ERROR`. ⚠ marks behaviour the
contract doesn't define yet.

New tables and columns for all endpoints: `sql/01_schema.sql`. Demo data: `sql/02_seed.sql`.

## M1 · `appointments-parse-intent`

```
Endpoint: appointments-parse-intent
Path: POST /appointments-parse-intent
Code: app/appointment_automation.py → parse_booking_request()
Needs: Gateway /api/llm (the AI)
Tables used: doctors
Errors: INVALID_INPUT 400, INTENT_NOT_UNDERSTOOD 422, AI_INVALID_OUTPUT 502, AI_UNAVAILABLE 503
Tested with: pytest (tests/test_intent.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** The AI never books. `summary_text` is written by our code, not by the AI. A `doctor_id` the AI makes up is dropped. The AI only gets the text, today's date, the doctor list (English and Arabic names) and the specialty list.

**What M1 understands, using only the contract's fields** (prompt `intent_v6`):

| The patient writes | intent | summary_text |
|---|---|---|
| "next week" / "الأسبوع الجاي" | Saturday to Friday of next week: the week starts on Saturday, as in Egypt (our code picks these dates; on a Friday, next week starts tomorrow) | "Sat 7 Nov to Fri 13 Nov, any time" |
| "as soon as possible" / "أقرب موعد" | today to 6 days later (our code picks these dates), `any` | "As soon as possible: Wed 4 Nov to Tue 10 Nov, any time" |
| "at 10 pm" / "الساعة 10 بالليل" (a time, no day) | the next 7 days starting tomorrow, `evening` | "Any day: Thu 5 Nov to Wed 11 Nov, evening, around 22:00" (the booking page reads "Any day:" / "أي يوم:" and asks which day) |
| "tomorrow at 4pm" / "بكرا الساعة ٤ العصر" | the day, and the part of the day of that time (`afternoon`) | "Thu 5 Nov, afternoon, around 16:00" |
| "with Dr. Sarah" / "مع د. سارة" | `doctor_id: "doc_004"` | "…, with Dr. Sarah El-Masry" |
| "with Dr. Mona" (no such doctor) | `doctor_id: null` | "…. We couldn't find the doctor you named, so all doctors are shown." |
| "a cardiologist" / "دكتور أطفال" | `specialty: "Cardiology"` (the clinic's name), `doctor_id: null` | "…, Cardiology" |
| "a dermatologist" (nobody here) | `specialty: null` | "…. We don't have a doctor for the specialty you asked for, so all doctors are shown." |

⚠ The contract's M1 example ("next week in the morning", asked on Wed 4 Nov) shows Mon 9 to Sun 15 Nov. Since
2026-12-03 M1 answers Sat 7 to Fri 13 Nov for it: the same fields with the same meaning (the dates the patient meant),
with the week starting on Saturday.

A specialty is never chosen from symptoms ("chest pain" gives no specialty). The contract keeps `doctor_id` for a doctor
the patient named, so for a specialty the **page** picks the doctor (the booking page uses the clinic's doctor list).
⚠ The contract has no field for an exact time, so the time is only in `summary_text` as `HH:MM`; the booking page reads
it back to put the slots nearest that time first. Keep the `HH:MM` if the wording changes.

Sample request:

```json
{
  "patient_id": "pat_001",
  "text": "next week in the morning",
  "language": "en",
  "today": "2026-11-09"
}
```

Sample response (200):

```json
{
  "intent": {
    "action": "book",
    "date_from": "2026-11-14",
    "date_to": "2026-11-20",
    "time_of_day": "morning",
    "doctor_id": null,
    "specialty": null
  },
  "summary_text": "Sat 14 Nov to Fri 20 Nov, morning",
  "confidence": 0.9
}
```

**No `follow_up` field.** An optional question for what the patient left out was tried; on 2026-12-01 Mahmoud
decided to keep the contract as it is, so it was removed and M1 sends only the contract's fields (a test checks
this). Instead, step 1 of the booking page goes on as a short conversation when the first message leaves something
out. The page writes the question, the patient types, says or taps an answer, and M1 reads the whole request again
with the answer added after a label ("I want to book at 10 pm. Visit day: Sunday"). It asks:

| M1's answer | The page asks |
|---|---|
| 422 `INTENT_NOT_UNDERSTOOD` (no day and no time) | "When would you like to come?" (Tomorrow morning / Next week / As soon as possible) |
| `summary_text` starts with "Any day:" / "أي يوم:" (a time, no day) | "Which day would you like to come?" (Tomorrow / Next week / Any day is fine) |
| `time_of_day: "any"` (no time, or any time is fine) | "What time of day suits you?" (Morning / Afternoon / Evening / Any time is fine) |
| `doctor_id` and `specialty` both `null` (no doctor or specialty, or one we don't have) | "Which doctor or specialty would you like?" (the clinic's five specialties / Any doctor is fine), unless the booking link already chose a doctor (`?doctor=`) |

They come in that order, one at a time, and each reply first says back what M1 understood ("Got it, Sunday 6
December."), from the contract's fields and the summary's "As soon as possible:" / "Any day:" starts. Every answer is
handled the same way, whatever the question:

- **It has what was asked** (M1's new answer fills it): go on to the next question. An answer to another question
  ("tomorrow" to the time question) is kept too, and the open question is asked again without an apology.
- **No preference** ("not sure", "whatever", "مش عارف", "Any … is fine"): the question is settled without asking M1
  again. Before M1 understood anything, it means the earliest free times: M1 reads "When: As soon as possible", and the
  day and time aren't asked. "Any time", "any doctor" or "whenever" anywhere, even in the first message, settle that
  question too. These phrases are a word list in English and Arabic, on the page.
- **Nothing in it for the question** ("potato", or a doctor we don't have): the answer is quoted and the same question
  asked again, in other words the second time. It isn't added to the request M1 reads.

Then step 2 shows the result as before. Requests and answers are only `text`, so the contract stays the same. Code:
`src/features/appointments/models/booking-chat.ts` and `components/BookingChat.tsx`.

**Typed or spoken.** Under the request box, "Speak instead of typing" lets the patient say the request: the browser
turns the voice into text and adds it to the box (still within 300 characters), where the patient can correct it
before sending. M1 receives the same `text` either way, so nothing changes here. It needs a browser with speech
recognition (Google Chrome, Edge, Safari; Chrome sends the voice to Google's speech service to convert it). Firefox
doesn't show the button, and browsers without the speech service (Vivaldi, Brave) show "Voice input is not available
here. Try Google Chrome…". Code: `src/shared/ui/VoiceInputButton.tsx`.

## M2 · `appointments-slots`

```
Endpoint: appointments-slots
Path: POST /appointments-slots
Code: app/appointment_automation.py → list_free_slots()
Needs: Postgres
Tables used: doctor_slots, doctors, appointments
Errors: INVALID_INPUT 400, INVALID_DATE_RANGE 400, DOCTOR_NOT_FOUND 404
Tested with: pytest (tests/test_appointments.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Only future slots. morning is before 12:00, afternoon 12:00–17:00, evening after 17:00 (same as the page's mock). Demo slots: every doctor, 09:00–19:30, for the next 21 days.

Sample request:

```json
{
  "date_from": "2026-11-10",
  "date_to": "2026-11-10",
  "time_of_day": "morning",
  "doctor_id": "doc_003"
}
```

Sample response (200): Shortened: the first 2 of 6 items are shown.

```json
{
  "items": [
    {
      "slot_id": "slot_20261110_0900_doc_003",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Tarek Mansour",
      "start": "2026-11-10T09:00:00+02:00",
      "end": "2026-11-10T09:30:00+02:00"
    },
    {
      "slot_id": "slot_20261110_0930_doc_003",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Tarek Mansour",
      "start": "2026-11-10T09:30:00+02:00",
      "end": "2026-11-10T10:00:00+02:00"
    }
  ],
  "total": 6
}
```

## M3 · `appointments-create`

```
Endpoint: appointments-create
Path: POST /appointments-create
Code: app/appointment_automation.py → book_appointment()
Needs: Postgres, gateway /api/audit (and /api/tts when the patient prefers audio)
Tables used: appointments, doctor_slots, doctors, reminders, patient_preferences
Errors: INVALID_INPUT 400, PATIENT_NOT_FOUND 404, SLOT_NOT_FOUND 404, SLOT_TAKEN 409
Tested with: pytest (tests/test_appointments.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Also creates the 24-hour reminder. `reason_text` is never logged. A slot that has already started (M2 never offers one, but a page left open might send it) is refused with 400 `INVALID_INPUT`, details `["slot_id: this slot has already started"]`. Otherwise the visit job would mark it completed and send a check-in for a visit that never happened. The contract has no better code: `SLOT_TAKEN` is only for "someone else booked it first".

**Typed or spoken.** The page's reason box has the same "Speak instead of typing" button as M1. M3 receives the same
`reason_text` either way.

Sample request:

```json
{
  "patient_id": "pat_001",
  "slot_id": "slot_20261110_0900_doc_003",
  "reason_text": null
}
```

Sample response (201):

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001",
  "doctor_id": "doc_003",
  "doctor_name": "Dr. Tarek Mansour",
  "start": "2026-11-10T09:00:00+02:00",
  "end": "2026-11-10T09:30:00+02:00",
  "status": "booked",
  "reminder_at": "2026-11-09T09:00:00+02:00"
}
```

## M4 · `appointments-list`

```
Endpoint: appointments-list
Path: POST /appointments-list
Code: app/appointment_automation.py → list_appointments()
Needs: Postgres
Tables used: appointments, doctor_slots, doctors
Errors: INVALID_INPUT 400, PATIENT_NOT_FOUND 404
Tested with: pytest (tests/test_appointments.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Sorted by start, earliest first.

Sample request:

```json
{
  "patient_id": "pat_001",
  "status": null
}
```

Sample response (200):

```json
{
  "items": [
    {
      "appointment_id": "apt_0001",
      "patient_id": "pat_001",
      "doctor_id": "doc_003",
      "doctor_name": "Dr. Tarek Mansour",
      "start": "2026-11-10T09:30:00+02:00",
      "end": "2026-11-10T10:00:00+02:00",
      "status": "booked",
      "reminder_at": "2026-11-09T09:30:00+02:00"
    }
  ],
  "total": 1
}
```

## M5 · `appointments-cancel`

```
Endpoint: appointments-cancel
Path: POST /appointments-cancel
Code: app/appointment_automation.py → cancel_appointment()
Needs: Postgres, gateway /api/audit
Tables used: appointments, reminders
Errors: INVALID_INPUT 400, APPOINTMENT_NOT_FOUND 404, ALREADY_CANCELLED 409, APPOINTMENT_NOT_EDITABLE 409
Tested with: pytest (tests/test_appointments.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** ⚠ There is no 'cancelled' reminder status, so the visit's reminder is deleted unless the patient already answered it.

Sample request:

```json
{
  "appointment_id": "apt_0002",
  "patient_id": "pat_002"
}
```

Sample response (200):

```json
{
  "appointment_id": "apt_0002",
  "status": "cancelled"
}
```

## M6 · `appointments-reschedule`

```
Endpoint: appointments-reschedule
Path: POST /appointments-reschedule
Code: app/appointment_automation.py → reschedule_appointment()
Needs: Postgres, gateway /api/audit (and /api/tts for audio)
Tables used: appointments, doctor_slots, reminders
Errors: INVALID_INPUT 400, APPOINTMENT_NOT_FOUND 404, SLOT_NOT_FOUND 404, SLOT_TAKEN 409, APPOINTMENT_NOT_EDITABLE 409
Tested with: pytest (tests/test_appointments.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** A cancelled appointment is APPOINTMENT_NOT_EDITABLE (M6 has no ALREADY_CANCELLED). Moving to another doctor's slot changes `doctor_id`. Moving to a slot that has already started is refused like in M3 (400 `INVALID_INPUT`).
A visit only moves later (decided 2026-12-03): a slot that doesn't start after the visit, its own included, is refused
the same way, details `["new_slot_id: the new time must be later than the visit"]` (the contract has no other code for
it). The booking page asks for the new time like booking step 1 (typed or spoken, with the same follow-up questions)
and offers only the same doctor's free times after the visit, never one when the patient has another booked visit.

Sample request:

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001",
  "new_slot_id": "slot_20261110_0930_doc_003"
}
```

Sample response (200):

```json
{
  "appointment_id": "apt_0001",
  "patient_id": "pat_001",
  "doctor_id": "doc_003",
  "doctor_name": "Dr. Tarek Mansour",
  "start": "2026-11-10T09:30:00+02:00",
  "end": "2026-11-10T10:00:00+02:00",
  "status": "booked",
  "reminder_at": "2026-11-09T09:30:00+02:00"
}
```

## M7 · `preferences-get`

```
Endpoint: preferences-get
Path: POST /preferences-get
Code: app/reminder_format_router.py → get_reminder_preferences()
Needs: Postgres
Tables used: patient_preferences, patients
Errors: INVALID_INPUT 400, PATIENT_NOT_FOUND 404
Tested with: pytest (tests/test_reminders.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** No saved row returns the contract defaults: text, ["09:00"], en, updated_at null.

Sample request:

```json
{
  "patient_id": "pat_001"
}
```

Sample response (200):

```json
{
  "patient_id": "pat_001",
  "format": "text",
  "times": [
    "09:00"
  ],
  "language": "en",
  "updated_at": null
}
```

## M8 · `preferences-update`

```
Endpoint: preferences-update
Path: POST /preferences-update
Code: app/reminder_format_router.py → save_reminder_preferences()
Needs: Postgres
Tables used: patient_preferences, patients
Errors: INVALID_INPUT 400, PATIENT_NOT_FOUND 404
Tested with: pytest (tests/test_reminders.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** `times` are saved sorted. Existing reminders keep the format they were created with.

Sample request:

```json
{
  "patient_id": "pat_001",
  "format": "audio",
  "times": [
    "08:00",
    "20:00"
  ],
  "language": "en"
}
```

Sample response (200):

```json
{
  "patient_id": "pat_001",
  "format": "audio",
  "times": [
    "08:00",
    "20:00"
  ],
  "language": "en",
  "updated_at": "2026-11-09T20:40:58+02:00"
}
```

## M9 · `reminders-list`

```
Endpoint: reminders-list
Path: POST /reminders-list
Code: app/medication_reminders.py → list_reminders()
Needs: Postgres
Tables used: reminders, patients
Errors: INVALID_INPUT 400, PATIENT_NOT_FOUND 404
Tested with: pytest (tests/test_reminders.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Newest first; `total` is the number of items returned. Reminders that aren't audio have `audio: {url: null, transcript: null}`. `actions` is empty once the patient answered.
A check-in's reminder closes when the check-in needs no answer (2026-12-03): answering it (M12) makes the reminder
`acknowledged`, and when the check-in expires the job makes it `dismissed` (M9 has no "expired" status). The reminders
page asks for 50 reminders and shows them in tabs by status: Active (`sent`, `snoozed`), Upcoming (`pending`, without
buttons) and History (`acknowledged`, `dismissed`).
`source_id` (contract 0.3, agreed with Mahmoud 2026-12-03) says what the reminder is about: the check-in (`fu_…`) for a
follow-up reminder, the appointment (`apt_…`) for an appointment reminder, `null` for medication (its ids are this
service's stand-ins). With it the page's check-in reminder opens its check-in, and the Follow-ups page lists the open
ones. A check-in reminder names the doctor and the visit day, so several open check-ins can be told apart.

Sample request:

```json
{
  "patient_id": "pat_001",
  "status": null,
  "limit": 20
}
```

Sample response (200):

```json
{
  "items": [
    {
      "reminder_id": "rem_0002",
      "type": "appointment",
      "source_id": "apt_0001",
      "format": "audio",
      "scheduled_at": "2026-11-09T09:30:00+02:00",
      "status": "pending",
      "lock_screen_text": "You have a reminder in MedAssist",
      "title": "Appointment reminder",
      "body_text": "You have an appointment with Dr. Tarek Mansour on 2026-11-10 at 09:30.",
      "icon": "calendar",
      "audio": {
        "url": "http://gateway-stub/audio/ba0dc44e60d2.mp3",
        "transcript": "Appointment reminder. You have an appointment with Dr. Tarek Mansour on 2026-11-10 at 09:30."
      },
      "actions": [
        "confirm",
        "dismiss"
      ]
    }
  ],
  "total": 1
}
```

## M10 · `reminders-ack`

```
Endpoint: reminders-ack
Path: POST /reminders-ack
Code: app/medication_reminders.py → answer_reminder()
Needs: Postgres
Tables used: reminders
Errors: INVALID_INPUT 400, REMINDER_NOT_FOUND 404, REMINDER_ALREADY_HANDLED 409
Tested with: pytest (tests/test_reminders.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** `next_scheduled_at` is now + snooze_minutes. A snoozed reminder is sent again by the job when the snooze ends.

Sample request:

```json
{
  "reminder_id": "rem_0002",
  "patient_id": "pat_001",
  "action": "snooze",
  "snooze_minutes": 15
}
```

Sample response (200):

```json
{
  "reminder_id": "rem_0002",
  "status": "snoozed",
  "next_scheduled_at": "2026-11-09T20:55:58+02:00"
}
```

## M11 · `followups-get`

```
Endpoint: followups-get
Path: POST /followups-get
Code: app/follow_up_automation.py → get_checkin()
Needs: Postgres
Tables used: followups, followup_questions, patient_preferences
Errors: INVALID_INPUT 400, FOLLOWUP_NOT_FOUND 404, FOLLOWUP_EXPIRED 409
Tested with: pytest (tests/test_followups.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** ⚠ Follow-ups are created by a job when a visit ends (the contract has no endpoint for it). Questions come in the patient's preferred language. An answered check-in is returned read-only. A check-in still unanswered 3 days after its reminder gets one more reminder, only once (job `remind_unanswered_checkins`): type `followup` as usual, worded "Your check-in is still open. Your doctor would still like to hear how you are. Please answer by 2026-12-07.".

Sample request:

```json
{
  "followup_id": "fu_0001",
  "patient_id": "pat_001"
}
```

Sample response (200):

```json
{
  "followup_id": "fu_0001",
  "visit_id": "visit_0001",
  "status": "pending",
  "questions": [
    {
      "question_id": "q1",
      "text": "How are you feeling compared to your last visit?",
      "type": "choice",
      "choices": [
        {
          "value": "better",
          "label": "Better"
        },
        {
          "value": "same",
          "label": "The same"
        },
        {
          "value": "worse",
          "label": "Worse"
        }
      ]
    },
    {
      "question_id": "q2",
      "text": "Is there anything else you want your doctor to know?",
      "type": "free",
      "choices": []
    }
  ],
  "expires_at": "2026-11-17T23:59:00+02:00"
}
```

## M12 · `followups-reply`

```
Endpoint: followups-reply
Path: POST /followups-reply
Code: app/follow_up_automation.py → submit_answers()
Needs: Postgres, gateway /api/llm and /api/audit
Tables used: followups, followup_answers, followup_questions
Errors: INVALID_INPUT 400, FOLLOWUP_NOT_FOUND 404, FOLLOWUP_ALREADY_ANSWERED 409, FOLLOWUP_EXPIRED 409, AI_INVALID_OUTPUT 502, AI_UNAVAILABLE 503
Tested with: pytest (tests/test_followups.py, tests/test_privacy.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Fixed rule first: worse (and ⚠ same) is flagged. The AI may add a flag, never remove one. If the AI is down, the answers and the flag are saved, 503 is returned, and a job adds the summary later. ⚠ Karim's alert service has no shape yet: the flagged item in M13 is the alert.

**Warning signs:** the fixed rule also flags warning-sign words in the free text (typed or the checked voice transcript), in English and Arabic: chest pain, trouble breathing, bleeding, fainting, seizure, thoughts of self-harm, swelling of the face or throat, stroke signs. `flag_reason` names them, e.g. `"Patient mentions: chest pain"`. This works even when the AI is down. Words can't tell "no chest pain" from "chest pain", so the rule may flag a check-in that didn't need it, never miss one it knows. The AI also returns the signs it reads, so it can catch ones the words miss ("everything went dark and I fell" → `"AI notes a possible warning sign: fainting"`). The trend still comes from the patient's choice. ⚠ Karim must approve the word list (`WARNING_WORDS`). The patient's message is the same whether or not they were flagged, as the contract requires.

**Voice answers from the website** (2026-12-03): the browser's own speech recognition turns the patient's words into
text, the patient corrects it, and the answer arrives as `input_method: "voice"` with that text and `audio_url: null`
(no recording is kept). The page no longer calls speech to text (S6) with a made-up audio address.

**Summary details** (prompt `followup_v2`): a question or request from the patient is kept ("Patient asks whether they can go back to the gym next week."), and text that says nothing about their health ("potato", "test") is left out. Measured on the real model in `evals/results.md`.

Sample request:

```json
{
  "followup_id": "fu_0001",
  "patient_id": "pat_001",
  "language": "en",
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
      "input_method": "text",
      "choice": null,
      "text": "The pain is still there at night",
      "audio_url": null
    }
  ]
}
```

Sample response (200):

```json
{
  "followup_id": "fu_0001",
  "status": "answered",
  "confirmation_message": "Thank you. Your doctor will review your answers."
}
```

## M13 · `followups-doctor-list`

```
Endpoint: followups-doctor-list
Path: POST /followups-doctor-list
Code: app/follow_up_automation.py → list_for_doctor()
Needs: Postgres
Tables used: followups, patients
Errors: INVALID_INPUT 400
Tested with: pytest (tests/test_followups.py) + Postman; all cases in 6.2 and 6.3
```

**Known limits:** Flagged first, then newest. An unknown doctor gets an empty list (M13 has no not-found code). ⚠ approval_status changes through /api/approvals (5.4) via an extra endpoint, /followups-approval. Only a summary can be reviewed: a check-in the patient hasn't answered, or one whose AI summary is still missing, gets 400 `INVALID_INPUT` (an `edit` that writes the summary is allowed). The website's doctor page lists answered check-ins, with the waiting and expired ones on their own tabs (M13's `status`).

Sample request:

```json
{
  "doctor_id": "doc_003",
  "status": null,
  "flagged_only": false,
  "limit": 50
}
```

Sample response (200):

```json
{
  "items": [
    {
      "followup_id": "fu_0001",
      "patient_id": "pat_001",
      "patient_name": "Demo Patient One",
      "answered_at": "2026-11-09T20:40:58+02:00",
      "trend": "worsening",
      "flagged": true,
      "flag_reason": "Patient reports symptoms are worse",
      "ai_summary": "Patient says: worse; The pain is still there at night",
      "approval_status": "draft"
    }
  ],
  "total": 1
}
```
