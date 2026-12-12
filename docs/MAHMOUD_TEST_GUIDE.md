# Mahmoud Features — Website Testing Guide

Simple step-by-step guide to verify all of **Mahmoud's features** (**① Registration & Retrieval**, **② Summarization + Read-Aloud**, **⑬ Daily Doctor Briefing + Audio**) on the live website.

---

## Demo Accounts (Password: `Clinic@2026`)

| Role | Email | ID |
|---|---|---|
| **Doctor** | `dr.tarek@clinic.medassist.local` | `doc_003` |
| **Patient** | `patient1@clinic.medassist.local` | `pat_001` |
| **Admin** | `admin@clinic.medassist.local` | — |

---

## 1. Patient Registration & Retrieval (`①` — `P1`, `P2`)

1. **Log in as Doctor** (`dr.tarek@clinic.medassist.local`) and open **Patients** (`/patients`) from the sidebar.
2. **Validation check:**
   - Click **Register New Patient (P1)**.
   - Leave **Full Name** empty (or type an invalid email) and click **Register Patient**.
   - **Expected:** The modal stays open, preserves your typed fields, and displays an inline error.
3. **Register a new patient:**
   - Fill **Full Name**, **Date of Birth** (`1992-05-10`), **Gender**, **Preferred Language** (`ar`), and optional **Phone / Email / City**.
   - Click **Register Patient**.
   - **Expected:** Modal closes, a green confirmation banner shows the new `pat_...` ID, and the patient card appears in the grid.
4. **Persistence check:**
   - Press **F5** (refresh the page).
   - **Expected:** The newly created patient remains in the list.
5. **Search & record retrieval:**
   - Type part of the new patient's name in the search input → **Expected:** List filters immediately.
   - Click **Record & Read-Aloud** → **Expected:** Opens `/patients/pat_...` showing demographics, **Medical History & Conditions**, **Active Medications**, and **Recent Clinic Visits**.

---

## 2. Patient File Summarization & Read-Aloud (`②` — `P3`, `S4`, `P4`)

Stay logged in as **Doctor** and open **`/patients/pat_002`** (or your newly registered patient):

1. **Generate AI draft:**
   - On the **Clinical Record & AI Summary** tab, click **Generate New Draft Summary**.
   - **Expected:** An Arabic plain-language summary + structured sections appear with English medicine names (e.g., `Levothyroxine Sodium`), a **`draft`** badge, and the live LLM model name.
2. **Approval safety gate:**
   - Switch to the **Read-Aloud Record (🔊)** tab before approving.
   - **Expected:** Blocked by the **Read-Aloud Audio Requires Doctor Approval First** notice (no audio generated).
3. **Reject & regenerate:**
   - Return to the **Clinical Record & AI Summary** tab.
   - Click **Reject** → confirm without a reason is disabled → enter a clinical reason → click **Confirm Reject**.
   - **Expected:** Status updates to **`rejected`**.
   - Click **Generate New Draft Summary** again → **Expected:** A fresh **`draft`** is created.
4. **Edit & Approve:**
   - Click **Edit & Approve**, modify a sentence, and click **Save Edit & Approve**.
   - **Expected:** Status becomes **`approved`** and your edited text is displayed.
5. **Read-Aloud playback & sync:**
   - Switch to the **Read-Aloud Record (🔊)** tab.
   - **Expected:**
     - **Play** streams the WAV audio cleanly.
     - Speed buttons (**`0.75x`**, **`1x`**, **`1.25x`**, **`1.5x`**, **`2x`**) change playback speed.
     - Clicking **Section 2** jumps audio to that section's timestamp and highlights it.
     - The right-hand **Complete Written Transcript Equivalent** shows both English and Arabic medicine names (e.g., `Metformin HCl (ميتفورمين هيدروكلوريد)`).

---

## 3. Patient Access & Privacy Isolation (`①` + `②`)

1. **Log out** and **log in as Patient** (`patient1@clinic.medassist.local`).
2. Open **My Record & Audio** (`/patients/pat_001`) from the sidebar.
   - **Expected:** Patient sees only **approved** summary text and read-aloud audio (any `draft` shows *"Medical Record Summary Pending Doctor Review"*).
3. Manually visit `/patients/pat_002` or `/patients/briefing`.
   - **Expected:** Access is blocked/redirected (patients cannot view other patients' charts or doctor briefings).

---

## 4. Daily Doctor Briefing & Audio (`⑬` — `P5`)

1. **Doctor view:**
   - **Log in as Doctor** and open **Daily Briefing** (`/patients/briefing`).
   - **Expected:**
     - No dropdown to select other doctors is shown (locked to Dr. Tarek).
     - Header shows Dr. Tarek + today's date (`Africa/Cairo`).
     - **Today's Visits**, **Pending Approvals**, **Priority Case Alerts**, and **Today's Clinic Schedule** show real `HH:MM` times and visit reasons (or a clean empty message if no visits today).
2. **Audio & bilingual cache:**
   - Click **Play** on **Listen to Audio Daily Briefing** → **Expected:** Audio plays and matches **Daily Briefing Written Transcript**.
   - Switch **AR ↔ EN** at the top right, then switch back to **AR**.
   - **Expected:** Both languages preserve their own summary, audio, and non-zero **Pending Approvals** count (switching languages does not overwrite the other).
3. **Live cross-gateway booking sync (optional):**
   - Log in as **Patient** → open **Book Appointment** (`/appointments/book`) and book an appointment **for today** with Dr. Tarek.
   - Log back in as **Doctor** → open `/patients/briefing` → click **Refresh Briefing**.
   - **Expected:** **Today's Visits** increases by `+1` and the newly booked appointment appears in **Today's Clinic Schedule**.
4. **Admin view:**
   - **Log in as Admin** (`admin@clinic.medassist.local`) and open `/patients/briefing`.
   - **Expected:** The doctor selector dropdown is visible and switches cleanly between doctors.
