# MedAssist AI — Clinical Intelligence & Patient Care Web Application

[![TypeScript Strict](https://img.shields.io/badge/TypeScript-Strict-blue.svg)](https://www.typescriptlang.org/)
[![React 19](https://img.shields.io/badge/React-19-61dafb.svg)](https://react.dev/)
[![Tailwind CSS v4](https://img.shields.io/badge/Tailwind_CSS-v4-38bdf8.svg)](https://tailwindcss.com/)
[![TanStack Query v5](https://img.shields.io/badge/TanStack_Query-v5-ff4154.svg)](https://tanstack.com/query)
[![WCAG 2.2 AA](https://img.shields.io/badge/Accessibility-WCAG_2.2_AA-emerald.svg)](https://www.w3.org/WAI/standards-guidelines/wcag/)
[![Tests Passing](https://img.shields.io/badge/Tests-Vitest%20%2B%20Playwright%20Passing-brightgreen.svg)]()

MedAssist AI is a clinical web application built with **React 19**, **TypeScript (strict, zero `any`)**, **Vite**, **TanStack Query v5**, **Tailwind CSS v4**, and **Radix UI**.

All backend capabilities are designed as n8n / Python clinical workflows behind a single gteway. The application is completely decoupled from backend deployments through a contact-driven **Mock & Real dual API architecture** driven strictly by `api-contract.md`

---

## 📑 Table of Contents

- [Architectural Principles](#-architectural-principles)
- [Feature Registry Pattern](#-feature-registry-pattern)
- [Contract-Driven Endpoints & Mock Switching](#-contract-driven-endpoints--mock-switching)
- [Teammate Workflows Supported](#-teammate-workflows-supported)
  - [Mazen: Appointments & Care (M1–M13)](#mazen-appointments--care-m1m13)
  - [Nourhan: Knowledge & Education (N1–N10)](#nourhan-knowledge--education-n1n10)
  - [Shared Gateway Services (S1, S4, S6)](#shared-gateway-services-s1-s4-s6)
- [Design System & Accessibility (WCAG 2.2 AA)](#-design-system--accessibility-wcag-22-aa)
- [Developer Sandbox Panel](#-developer-sandbox-panel)
- [Getting Started](#-getting-started)
- [Test Accounts](#-test-accounts)
- [Testing Suite](#-testing-suite)
- [Project Directory Layout](#-project-directory-layout)

---

## 🏛 Architectural Principles

1. **Single Source of Truth (`api-contract.md`)**:
   Zero invented fields or status codes. Every endpoint payload, parameter, status code, and error code strictly matches the contract.
2. **Feature Registry Isolation**:
   The sidebar navigation, home hub cards, and data router are all dynamically generated from `src/features/_registry/feature-registry.ts`.
3. **Pluggable Mock & HTTP Implementations**:
   Every feature provides an API interface (`XxxApi`), a `MockApi` with realistic clinical behaviors, an `HttpApi` calling `/api/...`, and a `Service` delegating via `executeApiCall()`.
4. **Resilient 4-State Data Boundaries**:
   Every asynchronous view is protected by `<QueryBoundary>`, guaranteeing four explicit visual states:
   - **Loading**: Pulse-animated skeletons (never a blank screen)
   - **Empty**: Contextual EmptyState with action guidance
   - **Error**: Friendly, localized error message from `error-messages.ts` with Retry button
   - **Success**: Typed children render
5. **Medical Policy & Privacy Enforcement**:
   - **Rule 2.7 (Privacy Shield)**: Lock-screen push notifications display generic text only; clinical details and drug names are revealed only after biometric/authenticated unlock.
   - **Grounded AI (No Hallucination)**: Educational content is drafted strictly from verified Knowledge Base citations (`sources` cannot be empty).
   - **Search Decline**: If similarity scores do not reach clinical thresholds, Knowledge Search returns `answerable: false` ("No reliable source found") rather than hallucinating an answer.
   - **Audio Accessibility**: Every audio recording is accompanied by a synchronized, visible transcript.

---

## 🧩 Feature Registry Pattern

To add a new feature developed by a teammate (e.g. Karim approvals or Beshoy transcription):

1. **Create the feature folder**:
   ```
   src/features/your-feature/
   ├── models/           # TypeScript types & Zod schemas from contract
   ├── mocks/            # Deterministic synthetic test data
   ├── api/              # api interface, mock, http, service, keys, queries
   ├── components/       # Feature-specific accessible UI components
   └── pages/            # Routable pages
   ```

2. **Register the feature in `src/features/_registry/feature-registry.ts`**:
   ```ts
   {
     id: 'telehealth',
     titleKey: 'nav.telehealth',
     descriptionKey: 'features.telehealth.description',
     icon: Video,
     section: 'care',
     owner: 'Karim',
     status: 'mock',
     roles: ['patient', 'doctor'],
     order: 6,
     routes: [
       {
         path: '',
         index: true,
         lazy: () => import('@/features/telehealth/pages/ConsultationRoomPage'),
       },
     ],
   }
   ```
   *The sidebar navigation, Home hub cards, role guards, and data routes update automatically.*

---

## 🔀 Contract-Driven Endpoints & Mock Switching

Every endpoint ID from `api-contract.md` is registered in `src/core/api/endpoints.config.ts`:

```ts
export const defaultEndpointsConfig: Record<string, EndpointConfig> = {
  M1:  { mode: 'mock', path: '/api/appointments/intent', owner: 'Mazen' },
  M2:  { mode: 'mock', path: '/api/appointments/slots', owner: 'Mazen' },
  M3:  { mode: 'mock', path: '/api/appointments/create', owner: 'Mazen' },
  // ...
  N1:  { mode: 'mock', path: '/api/knowledge/search', owner: 'Nourhan' },
  N7:  { mode: 'mock', path: '/api/education', owner: 'Nourhan' },
  S4:  { mode: 'mock', path: '/api/approvals', owner: 'Shared' },
};
```

### Flipping an Endpoint from Mock to Live
To connect an endpoint to a live backend webhook without modifying any UI code:
1. Open `src/core/api/endpoints.config.ts`.
2. Change `'mock'` to `'real'`.
3. Set your target gateway URL in `.env.local`:
   ```env
   VITE_API_BASE_URL=https://gateway.example.com
   VITE_GATEWAY_KEY=your-secure-shared-key
   ```
*Alternatively, use the in-app floating **Developer Sandbox Panel** to toggle any endpoint live/mock on the fly during development.*

---

## 🩺 Teammate Workflows Supported

### Mazen: Appointments & Care (M1–M13)
- **Book Appointment (Patient)**:
  - **Step 1 ("Tell us when")**: Free text request (up to 300 chars) + quick chips (`M1` intent parser)
  - **Step 2 ("Confirm details")**: Confidence meter and editable dates/time of day. AI never auto-books.
  - **Step 3 ("Pick a slot")**: Real-time slot grid grouped by day, doctor, and morning/afternoon/evening (`M2`)
  - **Step 4 ("Review & Book")**: Final summary, creates booking (`M3`), handles `SLOT_TAKEN` (409) with friendly retry flow.
- **My Appointments**: Filtered tabs (Upcoming, Past, Cancelled), cancellation modal with `ALREADY_CANCELLED` prevention (`M5`), and rescheduling flow reusing slot picker (`M6`).
- **Reminder Preferences (`M7`, `M8`)**: Multi-format selector (text, visual, audio) with real-time interactive preview, schedule chip picker (1–6 times), quiet hours, and language selector.
- **Reminders Center (`M9`, `M10`)**: Format-driven card rendering (Visual cards with large iconography, Audio cards with player and transcripts), actions (`taken`, `snooze` with 5/10/15/30/60 min picker, `dismiss`, `confirm`), and privacy simulator panel.
- **Follow-up Check-in (`M11`, `M12`)**: Step-by-step symptom assessment, choice options, and voice transcription via mock STT (`S6`) with mandatory patient review before submit.
- **Doctor Follow-ups Dashboard (`M13`)**: Triage table with flagged priority sort, clinical trend badges, AI summary draft badge, and one-click S4 approval.

### Nourhan: Knowledge & Education (N1–N10)
- **Knowledge Search (`N1`)**: Large search bar with organization, topic, and year filters. Results display passage score, relevance badges, and source provenance. Zero AI hallucinations — passages are shown verbatim. Shows "No reliable source found" when `answerable: false`.
- **Documents Ingestion Admin (`N2`–`N6`)**: Upload pipeline tracking (`uploaded` → `extracting` → `chunking` → `embedding` → `stored`), auto-polling every 2s during ingestion, chunk count display, and deletion safeguards (`DOCUMENT_IN_USE`).
- **Education Library (`N7`, `N8`)**: Verified medical article catalog. Patients only see doctor-approved content; clinicians see all. Synchronized audio narration and visible transcripts.
- **Content Detail (`N8`)**: Verified sources accordion, alternative language translation switcher (`translations[]`), and doctor review badge with Cairo timezone timestamps.
- **Content Generation (`N9`)**: Doctor-triggered educational generator. Fails safely with `NO_SOURCES_FOUND` (422) if the Knowledge Base lacks citations for the topic.
- **Doctor Review Queue (`N10`, `S4`)**: Clinician review queue showing source passages side-by-side with generated drafts. Approve, Reject (with required rationale), or Inline Edit & Approve actions.

### Shared Gateway Services (S1, S4, S6)
- **S1 (TTS)**: Text-to-speech audio streaming abstraction.
- **S4 (Approvals)**: Unified clinician approval gateway for educational drafts and follow-up summaries.
- **S6 (STT)**: Speech-to-text audio transcription with patient verification step.

---

## 🎨 Design System & Accessibility (WCAG 2.2 AA)

- **Color Tokens**: Built on high-contrast OKLCH CSS variables in `src/styles/tokens.css` with seamless Light and Dark mode support.
- **Touch Targets**: Minimum 44×44px interactive bounding box on all buttons, inputs, and tabs.
- **Focus Rings**: High-visibility `:focus-visible` outline rings with theme-aware offsets (`focus-ring`).
- **Accessibility Verification**: Tested with `@axe-core/playwright` across Home, Appointments, Reminders, and Education routes with **zero violations**.
- **Internationalization (i18next)**: Full English (`en`) and Arabic (`ar`) support with automated bidirectional layout flipping (`dir="rtl"`, logical spacing `ms-`, `me-`, `ps-`, `pe-`, and directional icon flipping).
- **Reduced Motion**: All animations and transitions respect `@media (prefers-reduced-motion: reduce)`.

---

## 🛠 Developer Sandbox Panel

Accessible in development mode (`import.meta.env.DEV`) via the floating button at bottom-start:
- **Simulated Latency Slider**: Adjust simulated response latency from 0ms to 2000ms.
- **Forced Error Simulation**: Force any contract error code (`SLOT_TAKEN`, `NO_SOURCES_FOUND`, `CONTENT_NOT_APPROVED`, `TIMEOUT`, etc.) to test error boundaries without modifying backend state.
- **Role Switcher**: Instantly switch between `patient`, `doctor`, and `admin` to verify role-based views.
- **Per-Endpoint Routing Table**: Toggle individual endpoints between `mock` and `real` with a single click.

---

## 🚀 Getting Started

### Prerequisites
- Node.js `v20+` or `v22+`
- npm `v10+`

### Installation
```bash
# Clone and install dependencies
git clone <repository-url>
cd MedAssist_AI
npm install
```

### Development Server
```bash
npm run dev
```
Open [http://localhost:3000](http://localhost:3000) in your browser.

### Production Build
```bash
npm run build
npm run preview
```

---

## 🔐 Test Accounts

Use the following demo/test accounts to explore each role-based portal (**Patient**, **Doctor**, and **Admin**):

| Role | Email | Password | Portal Scope |
|---|---|---|---|
| **Patient** | `patient1@clinic.medassist.local` | `Clinic@2026` | Appointments, symptoms, labs, reminders, record read-aloud |
| **Doctor** | `dr.tarek@clinic.medassist.local` | `Clinic@2026` | Daily briefing, patient charts & AI summaries, clinical review queues |
| **Admin** | `admin@yourclinic.com` | `MedAssist#2026` | Clinic users & doctors, safety rules, knowledge documents ingestion |

---

## 🧪 Testing Suite

### Unit & Integration Tests (Vitest + React Testing Library)
Runs 24 tests across API contract error mappings, appointment booking, reminder privacy, knowledge search decline rule, education audience permissions, and accessible badge rendering:
```bash
npm test
```

### End-to-End & Accessibility Tests (Playwright + Axe Core)
Executes 9 automated smoke flows and WCAG 2.2 AA automated accessibility audits:
```bash
npm run test:e2e
```

### Static Analysis
```bash
npm run lint
```

---

## 📁 Project Directory Layout

```
src/
├── app/                      # Root providers, layout shell, data router
│   ├── layout/               # AppShell, TopBar, Sidebar, MobileDrawer
│   ├── providers.tsx         # QueryClient, I18n, Theme, DevPanel providers
│   └── router.tsx            # Data router driving feature registry
├── core/                     # Core runtime infrastructure
│   ├── api/                  # ApiClient, ApiError, mock-runner, endpoints.config
│   ├── auth/                 # User role simulation stub (patient/doctor/admin)
│   ├── config/               # Strongly-typed VITE_ environment configuration
│   └── i18n/                 # Arabic & English locales and i18next init
├── dev/                      # Developer Sandbox Panel & Zustand store
├── shared/                   # Design system primitives & utilities
│   ├── ui/                   # Button, Input, StatusBadge, QueryBoundary,
│   │                         # PhoneFrame, Stepper, AudioPlayer, TranscriptView...
│   └── utils/                # cn (tailwind-merge + clsx)
├── features/                 # Modular feature domains
│   ├── _registry/            # Feature registry configuration & types
│   ├── home/                 # Hub page generated from registry
│   ├── appointments/         # Mazen: M1–M6
│   ├── reminders/            # Mazen: M7–M10
│   ├── followups/            # Mazen: M11–M13, S4, S6
│   ├── knowledge/            # Nourhan: N1–N6
│   └── education/            # Nourhan: N7–N10, S4
└── test/                     # Vitest global test setup
e2e/                          # Playwright smoke & WCAG 2.2 AA a11y tests
```
